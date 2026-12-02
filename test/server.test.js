import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, openDatabase } from '../server.js';

test('결제 후 조리와 식사 상태를 거쳐 퇴실하면 테이블이 비워진다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramen-pos-'));
  const dbPath = join(dir, 'orders.sqlite');
  const db = openDatabase(dbPath);
  const server = createApp(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, method = 'GET', body) => {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  };

  try {
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await fetch(base + '/kitchen')).status, 200);
    const initialState = (await call('/api/state')).data;
    assert.deepEqual(initialState.menu.ramen.map(item => item.name), ['열라면', '참깨라면']);
    assert.deepEqual(initialState.menu.toppings.map(item => item.name), ['추가 안 함', '파', '치즈', '떡']);
    const first = await call('/api/orders', 'POST', {
      tableNumber: 1, guestCount: 2,
      selections: [{ ramen: 'yeol', topping: 'green-onion' }, { ramen: 'sesame', topping: 'none' }]
    });
    assert.equal(first.status, 201);
    assert.equal(first.data.order.status, 'pending');
    assert.equal((await call('/api/state')).data.active.length, 1);

    const conflict = await call('/api/orders', 'POST', {
      tableNumber: 1, guestCount: 1, selections: [{ ramen: 'yeol', topping: 'none' }]
    });
    assert.equal(conflict.status, 409);

    const changed = await call(`/api/orders/${first.data.order.id}`, 'PATCH', {
      guestCount: 1, selections: [{ ramen: 'sesame', topping: 'cheese' }]
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.order.guestCount, 1);
    assert.equal(changed.data.order.selections[0].ramen, 'sesame');

    const paid = await call(`/api/orders/${first.data.order.id}/pay`, 'POST');
    assert.equal(paid.status, 200);
    assert.equal(paid.data.order.status, 'paid');
    assert.ok(paid.data.order.paidAt);
    const sessionId = paid.data.sessionId;
    assert.equal((await call('/api/state')).data.active[0].status, 'awaiting_cook');
    assert.equal((await call('/api/orders', 'POST', {
      tableNumber: 1, guestCount: 1, selections: [{ ramen: 'yeol', topping: 'none' }]
    })).status, 409);
    assert.equal((await call(`/api/sessions/${sessionId}/complete`, 'POST')).status, 409);
    assert.equal((await call(`/api/sessions/${sessionId}/start`, 'POST')).data.status, 'cooking');
    const cooking = await call('/api/state');
    assert.equal(cooking.data.active[0].status, 'cooking');
    assert.ok(cooking.data.active[0].cookingStartedAt);
    assert.equal((await call(`/api/sessions/${sessionId}/complete`, 'POST')).data.status, 'dining');
    const dining = await call('/api/state');
    assert.equal(dining.data.active[0].status, 'dining');
    assert.ok(dining.data.active[0].diningStartedAt);
    assert.equal(dining.data.metrics.waitToComplete.count, 1);
    assert.equal(dining.data.metrics.cookingToComplete.count, 1);
    assert.equal(dining.data.metrics.waitToDeparture.count, 0);
    assert.equal((await call(`/api/sessions/${sessionId}/depart`, 'POST')).data.status, 'departed');
    const departed = (await call('/api/state')).data;
    assert.equal(departed.active.length, 0);
    assert.equal(departed.metrics.waitToDeparture.count, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }

  const reopened = openDatabase(dbPath);
  try {
    const record = reopened.prepare("SELECT * FROM orders WHERE status = 'paid'").get();
    assert.equal(record.guest_count, 1);
    assert.deepEqual(JSON.parse(record.selections_json), [{ ramen: 'sesame', topping: 'cheese' }]);
    const session = reopened.prepare('SELECT * FROM table_sessions WHERE order_id = ?').get(record.id);
    assert.equal(session.status, 'departed');
    assert.ok(session.dining_started_at);
  } finally {
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('메뉴가 빠진 주문은 저장되지 않는다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramen-pos-'));
  const db = openDatabase(join(dir, 'orders.sqlite'));
  const server = createApp(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/orders`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tableNumber: 2, guestCount: 1, selections: [{ ramen: 'shin', topping: 'none' }] })
    });
    assert.equal(response.status, 400);
    assert.equal(db.prepare('SELECT count(*) AS count FROM orders').get().count, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('완료된 세션 구간만 평균 시간에 반영하고 퇴실 평균은 퇴실 후 계산한다', async () => {
  const db = openDatabase(':memory:');
  const server = createApp(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const getMetrics = async () => (await (await fetch(base + '/api/state')).json()).metrics;
  const addSession = (table, status, created, cooking, dining, departed) => {
    const order = db.prepare(`INSERT INTO orders
      (table_number, guest_count, selections_json, status, created_at, updated_at, paid_at)
      VALUES (?, 1, ?, 'paid', ?, ?, ?)`).run(
      table, JSON.stringify([{ ramen: 'yeol', topping: 'none' }]), created, created, created
    );
    db.prepare(`INSERT INTO table_sessions
      (order_id, table_number, status, created_at, cooking_started_at, dining_started_at, departed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      order.lastInsertRowid, table, status, created, cooking, dining, departed
    );
  };

  try {
    assert.deepEqual(await getMetrics(), {
      waitToComplete: { averageSeconds: null, count: 0 },
      cookingToComplete: { averageSeconds: null, count: 0 },
      waitToDeparture: { averageSeconds: null, count: 0 }
    });
    addSession(1, 'departed', '2026-01-01T10:00:00.000Z', '2026-01-01T10:02:00.000Z', '2026-01-01T10:10:00.000Z', '2026-01-01T10:30:00.000Z');
    addSession(2, 'dining', '2026-01-01T11:00:00.000Z', '2026-01-01T11:05:00.000Z', '2026-01-01T11:15:00.000Z', null);
    addSession(3, 'cooking', '2026-01-01T12:00:00.000Z', '2026-01-01T12:10:00.000Z', null, null);
    assert.deepEqual(await getMetrics(), {
      waitToComplete: { averageSeconds: 750, count: 2 },
      cookingToComplete: { averageSeconds: 540, count: 2 },
      waitToDeparture: { averageSeconds: 1800, count: 1 }
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
