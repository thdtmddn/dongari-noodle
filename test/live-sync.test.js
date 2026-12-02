import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp, openDatabase } from '../server.js';

test('connected clients are notified after every successful POS change', async t => {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const signal = AbortSignal.timeout(10000);
  const clients = [];
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeEventStreams();
    await Promise.allSettled(clients.map(reader => reader.cancel()));
    await closed;
    db.close();
  });

  async function subscribe() {
    const response = await fetch(origin + '/api/events', { signal });
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    clients.push(reader);
    let buffer = '';
    return async () => {
      for (;;) {
        const boundary = buffer.indexOf('\n\n');
        if (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = frame.split('\n').find(line => line.startsWith('data: '));
          if (data) return data.slice(6);
        } else {
          const chunk = await reader.read();
          assert.equal(chunk.done, false);
          buffer += chunk.value;
        }
      }
    };
  }
  const counter = await subscribe();
  const kitchen = await subscribe();
  assert.deepEqual(await Promise.all([counter(), kitchen()]), ['connected', 'connected']);

  async function change(path, method, body, status, expectedState) {
    const result = await fetch(origin + path, {
      method, signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    assert.equal(result.status, status);
    assert.deepEqual(await Promise.all([counter(), kitchen()]), ['changed', 'changed']);
    const current = await fetch(origin + '/api/state', { signal }).then(r => r.json());
    assert.equal(current.active[0]?.status, expectedState);
    return result.json();
  }
  const { order } = await change('/api/orders', 'POST', {
    tableNumber: 1, guestCount: 1, selections: [{ ramen: 'yeol', topping: 'none' }]
  }, 201, 'pending');
  await change('/api/orders/' + order.id, 'PATCH', {
    guestCount: 1, selections: [{ ramen: 'sesame', topping: 'cheese' }]
  }, 200, 'pending');
  const { sessionId } = await change('/api/orders/' + order.id + '/pay', 'POST', undefined, 200, 'awaiting_cook');
  const session = '/api/sessions/' + sessionId;
  await change(session + '/start', 'POST', undefined, 200, 'cooking');
  await change(session + '/complete', 'POST', undefined, 200, 'dining');
  await change(session + '/depart', 'POST', undefined, 200, undefined);
});
