// R07 sob concorrência: rajadas reais por HTTP contra o app numa porta efêmera.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { getSeats } from '../src/events/seats.js';
import { setupDb, resetDb, createEvent, userIdByEmail } from './helpers.js';

const KEY = 'catraca-parceiro-2026';

let server;
let base;
let orgA;
before(async () => {
  await setupDb();
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

async function purchase(eventId, i) {
  const res = await fetch(`${base}/api/partner/events/${eventId}/purchases`, {
    method: 'POST',
    headers: { 'X-Api-Key': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ buyerEmail: `carga${i}@example.com`, cardNumber: '4000000000000001' }),
  });
  return { status: res.status, body: await res.json() };
}

async function assertBurstResult(eventId, results) {
  const ok = results.filter((r) => r.status === 202);
  const soldOut = results.filter((r) => r.status === 409);
  assert.equal(ok.length, 5);
  assert.equal(soldOut.length, 25);
  for (const r of soldOut) assert.deepEqual(r.body, { error: 'sold_out' });
  assert.equal(new Set(ok.map((r) => r.body.code)).size, 5);
  const { rows } = await query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId]);
  assert.equal(rows[0].n, 5);
  assert.equal((await getSeats(pool, eventId)).available, 0);
}

test('30 compras simultâneas em lotação 5 vendem 5 (10 rodadas)', async () => {
  for (let round = 0; round < 10; round += 1) {
    const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 5, priceCents: 1000 });
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => purchase(eventId, i + 1)));
    await assertBurstResult(eventId, results);
  }
});

test('rajada em dois eventos ao mesmo tempo não interfere', async () => {
  const a = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const b = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const calls = [];
  for (let i = 0; i < 30; i += 1) calls.push(purchase(a, i).then((r) => ({ ev: a, ...r })), purchase(b, i).then((r) => ({ ev: b, ...r })));
  const results = await Promise.all(calls);
  await assertBurstResult(a, results.filter((r) => r.ev === a));
  await assertBurstResult(b, results.filter((r) => r.ev === b));
});
