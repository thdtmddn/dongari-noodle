import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const TABLE_COUNT = 8;
const MAX_GUESTS = 12;

export const menu = {
  ramen: [
    { id: 'yeol', name: '열라면' },
    { id: 'sesame', name: '참깨라면' }
  ],
  toppings: [
    { id: 'none', name: '추가 안 함' },
    { id: 'green-onion', name: '파' },
    { id: 'cheese', name: '치즈' },
    { id: 'rice-cake', name: '떡' }
  ]
};

export function openDatabase(file = process.env.DB_PATH || join(root, 'data', 'pos.sqlite')) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_number INTEGER NOT NULL CHECK (table_number BETWEEN 1 AND 8),
      guest_count INTEGER NOT NULL CHECK (guest_count BETWEEN 1 AND 12),
      selections_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      paid_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_order_per_table
      ON orders(table_number) WHERE status = 'pending';
    CREATE INDEX IF NOT EXISTS orders_status_updated
      ON orders(status, updated_at DESC);
    CREATE TABLE IF NOT EXISTS table_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
      table_number INTEGER NOT NULL CHECK (table_number BETWEEN 1 AND 8),
      status TEXT NOT NULL CHECK (status IN ('awaiting_cook', 'cooking', 'dining', 'departed')),
      created_at TEXT NOT NULL,
      cooking_started_at TEXT,
      dining_started_at TEXT,
      departed_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_session_per_table
      ON table_sessions(table_number) WHERE status != 'departed';
  `);
  return db;
}

function serialize(row) {
  return row && {
    id: row.id,
    tableNumber: row.table_number,
    guestCount: row.guest_count,
    selections: JSON.parse(row.selections_json),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    paidAt: row.paid_at
  };
}

function serializeSession(row) {
  return {
    ...serialize(row),
    status: row.session_status,
    sessionId: row.session_id,
    cookingStartedAt: row.cooking_started_at,
    diningStartedAt: row.dining_started_at
  };
}

function sessionMetrics(db) {
  const row = db.prepare(`SELECT
    AVG(CASE WHEN dining_started_at >= created_at
      THEN (julianday(dining_started_at) - julianday(created_at)) * 86400 END) AS wait_to_complete,
    COUNT(CASE WHEN dining_started_at >= created_at THEN 1 END) AS wait_to_complete_count,
    AVG(CASE WHEN dining_started_at >= cooking_started_at
      THEN (julianday(dining_started_at) - julianday(cooking_started_at)) * 86400 END) AS cooking_to_complete,
    COUNT(CASE WHEN dining_started_at >= cooking_started_at THEN 1 END) AS cooking_to_complete_count,
    AVG(CASE WHEN departed_at >= created_at
      THEN (julianday(departed_at) - julianday(created_at)) * 86400 END) AS wait_to_departure,
    COUNT(CASE WHEN departed_at >= created_at THEN 1 END) AS wait_to_departure_count
    FROM table_sessions`).get();
  const metric = (seconds, count) => ({
    averageSeconds: seconds === null ? null : Math.max(0, Math.round(seconds)),
    count
  });
  return {
    waitToComplete: metric(row.wait_to_complete, row.wait_to_complete_count),
    cookingToComplete: metric(row.cooking_to_complete, row.cooking_to_complete_count),
    waitToDeparture: metric(row.wait_to_departure, row.wait_to_departure_count)
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function validateOrder(data, requireTable) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('주문 정보가 올바르지 않습니다.');
  if (requireTable && (!Number.isInteger(data.tableNumber) || data.tableNumber < 1 || data.tableNumber > TABLE_COUNT)) {
    throw new Error('테이블을 다시 선택해 주세요.');
  }
  if (!Number.isInteger(data.guestCount) || data.guestCount < 1 || data.guestCount > MAX_GUESTS) {
    throw new Error('인원은 1명부터 12명까지 선택할 수 있습니다.');
  }
  if (!Array.isArray(data.selections) || data.selections.length !== data.guestCount) {
    throw new Error('인원별 메뉴를 모두 선택해 주세요.');
  }
  const ramenIds = new Set(menu.ramen.map(item => item.id));
  const toppingIds = new Set(menu.toppings.map(item => item.id));
  for (const person of data.selections) {
    if (!person || typeof person !== 'object' || !ramenIds.has(person.ramen) || !toppingIds.has(person.topping)) {
      throw new Error('인원별 라면과 토핑을 확인해 주세요.');
    }
  }
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) {
      const error = new Error('주문 정보가 너무 큽니다.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('JSON 형식의 주문 정보가 필요합니다.');
  }
}

export function createApp(db) {
  const subscribers = new Set();
  const notifyStateChanged = () => {
    for (const subscriber of subscribers) subscriber.write('data: changed\n\n');
  };

  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/api/health') {
        db.prepare('SELECT 1').get();
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no'
        });
        subscribers.add(res);
        const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 15000);
        res.once('close', () => {
          clearInterval(heartbeat);
          subscribers.delete(res);
        });
        res.write('retry: 2000\ndata: connected\n\n');
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const pending = db.prepare("SELECT * FROM orders WHERE status = 'pending'").all().map(serialize);
        const sessions = db.prepare(`SELECT o.*, s.id AS session_id, s.status AS session_status,
          s.cooking_started_at, s.dining_started_at
          FROM table_sessions s JOIN orders o ON o.id = s.order_id
          WHERE s.status != 'departed'`).all().map(serializeSession);
        const active = [...pending, ...sessions].sort((a, b) => a.tableNumber - b.tableNumber);
        const history = db.prepare("SELECT * FROM orders WHERE status = 'paid' ORDER BY paid_at DESC LIMIT 30").all().map(serialize);
        return sendJson(res, 200, { menu, tableCount: TABLE_COUNT, maxGuests: MAX_GUESTS, active, history, metrics: sessionMetrics(db) });
      }
      if (req.method === 'POST' && url.pathname === '/api/orders') {
        const data = await readJson(req);
        validateOrder(data, true);
        const now = new Date().toISOString();
        try {
          const session = db.prepare("SELECT id FROM table_sessions WHERE table_number = ? AND status != 'departed'").get(data.tableNumber);
          if (session) return sendJson(res, 409, { error: '이용 중인 테이블입니다. 퇴실 후 새 주문을 받을 수 있습니다.' });
          const result = db.prepare(`INSERT INTO orders
            (table_number, guest_count, selections_json, status, created_at, updated_at)
            VALUES (?, ?, ?, 'pending', ?, ?)`)
            .run(data.tableNumber, data.guestCount, JSON.stringify(data.selections), now, now);
          const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(result.lastInsertRowid);
          notifyStateChanged();
          return sendJson(res, 201, { order: serialize(order) });
        } catch (error) {
          if (error.message.includes('UNIQUE constraint failed')) return sendJson(res, 409, { error: '이미 주문이 진행 중인 테이블입니다.' });
          throw error;
        }
      }
      const editMatch = url.pathname.match(/^\/api\/orders\/(\d+)$/);
      if (req.method === 'PATCH' && editMatch) {
        const id = Number(editMatch[1]);
        const data = await readJson(req);
        validateOrder(data, false);
        const now = new Date().toISOString();
        const result = db.prepare(`UPDATE orders SET guest_count = ?, selections_json = ?, updated_at = ?
          WHERE id = ? AND status = 'pending'`)
          .run(data.guestCount, JSON.stringify(data.selections), now, id);
        if (!result.changes) return sendJson(res, 404, { error: '변경할 주문을 찾을 수 없습니다.' });
        notifyStateChanged();
        return sendJson(res, 200, { order: serialize(db.prepare('SELECT * FROM orders WHERE id = ?').get(id)) });
      }
      const payMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/pay$/);
      if (req.method === 'POST' && payMatch) {
        const id = Number(payMatch[1]);
        const now = new Date().toISOString();
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = db.prepare(`UPDATE orders SET status = 'paid', paid_at = ?, updated_at = ?
            WHERE id = ? AND status = 'pending'`).run(now, now, id);
          if (!result.changes) {
            db.exec('ROLLBACK');
            return sendJson(res, 404, { error: '결제 대기 중인 주문을 찾을 수 없습니다.' });
          }
          const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
          const session = db.prepare(`INSERT INTO table_sessions
            (order_id, table_number, status, created_at) VALUES (?, ?, 'awaiting_cook', ?)`)
            .run(id, order.table_number, now);
          db.exec('COMMIT');
          notifyStateChanged();
          return sendJson(res, 200, { order: serialize(order), sessionId: Number(session.lastInsertRowid) });
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      }
      const sessionMatch = url.pathname.match(/^\/api\/sessions\/(\d+)\/(start|complete|depart)$/);
      if (req.method === 'POST' && sessionMatch) {
        const id = Number(sessionMatch[1]);
        const action = sessionMatch[2];
        const transitions = {
          start: { from: 'awaiting_cook', to: 'cooking', column: 'cooking_started_at' },
          complete: { from: 'cooking', to: 'dining', column: 'dining_started_at' },
          depart: { from: 'dining', to: 'departed', column: 'departed_at' }
        };
        const { from, to, column } = transitions[action];
        const now = new Date().toISOString();
        const result = db.prepare(`UPDATE table_sessions SET status = ?, ${column} = ?
          WHERE id = ? AND status = ?`).run(to, now, id, from);
        if (!result.changes) return sendJson(res, 409, { error: '다른 화면에서 테이블 상태가 이미 변경되었습니다.' });
        notifyStateChanged();
        return sendJson(res, 200, { status: to, changedAt: now });
      }
      const staticFiles = {
        '/': ['index.html', 'text/html; charset=utf-8'],
        '/index.html': ['index.html', 'text/html; charset=utf-8'],
        '/kitchen': ['index.html', 'text/html; charset=utf-8'],
        '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
        '/app.js': ['app.js', 'text/javascript; charset=utf-8']
      };
      if (req.method === 'GET' && staticFiles[url.pathname]) {
        const [filename, type] = staticFiles[url.pathname];
        const body = await readFile(join(publicDir, filename));
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        return res.end(body);
      }
      sendJson(res, 404, { error: '페이지를 찾을 수 없습니다.' });
    } catch (error) {
      if (error instanceof Error && !error.status && error.message.startsWith('주문') ||
          error instanceof Error && !error.status && error.message.startsWith('인원') ||
          error instanceof Error && !error.status && error.message.startsWith('테이블') ||
          error instanceof Error && !error.status && error.message.startsWith('JSON')) {
        return sendJson(res, 400, { error: error.message });
      }
      if (error.status) return sendJson(res, error.status, { error: error.message });
      console.error(error);
      sendJson(res, 500, { error: '서버 오류가 발생했습니다.' });
    }
  });
  return Object.assign(server, {
    closeEventStreams() {
      for (const subscriber of subscribers) subscriber.end();
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const db = openDatabase();
  const port = Number(process.env.PORT) || 3000;
  const server = createApp(db).listen(port, '0.0.0.0', () => {
    console.log(`라면가게 POS: http://localhost:${port}`);
  });
  process.once('SIGTERM', () => {
    server.close(() => db.close());
    server.closeEventStreams();
  });
}
