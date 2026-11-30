import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { pool, query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { resolveDueTickets, startGatewayWorker } from '../src/sales/gateway-worker.js';
import { getSeats } from '../src/events/seats.js';
import { setupDb, resetDb, closeDb, createEvent, createTicket, userIdByEmail } from './helpers.js';

let eventId;
before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
  const orgA = await userIdByEmail('org.a@catraca.dev');
  eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 10 });
});
after(closeDb);

// Ingresso com resposta do gateway gravada; dueInSeconds negativo = vencido.
async function ticketWithGateway(status, outcome, dueInSeconds = -1) {
  const id = await createTicket({ eventId, status });
  await query(
    `UPDATE tickets SET gateway_outcome = $2, gateway_resolve_at = now() + $3 * interval '1 second' WHERE id = $1`,
    [id, outcome, dueInSeconds],
  );
  return id;
}

async function statusOf(id) {
  return (await query('SELECT status FROM tickets WHERE id = $1', [id])).rows[0].status;
}

test('aprovado vencido vira confirmed', async () => {
  const id = await ticketWithGateway('pending', 'approved');
  assert.equal(await resolveDueTickets(pool), 1);
  assert.equal(await statusOf(id), 'confirmed');
});

test('recusado vencido vira declined e libera vaga', async () => {
  const id = await ticketWithGateway('pending', 'declined');
  assert.equal((await getSeats(pool, eventId)).available, 9);
  await resolveDueTickets(pool);
  assert.equal(await statusOf(id), 'declined');
  assert.equal((await getSeats(pool, eventId)).available, 10);
});

test('não vencido continua pending', async () => {
  const id = await ticketWithGateway('pending', 'approved', 60);
  assert.equal(await resolveDueTickets(pool), 0);
  assert.equal(await statusOf(id), 'pending');
});

test('resposta para não pendente é descartada', async () => {
  const cases = [
    ['cancelled', 'approved'],
    ['refunded', 'declined'],
    ['confirmed', 'declined'],
    ['declined', 'approved'],
  ];
  const ids = [];
  for (const [status, outcome] of cases) ids.push(await ticketWithGateway(status, outcome));
  assert.equal(await resolveDueTickets(pool), 0);
  for (let i = 0; i < cases.length; i += 1) assert.equal(await statusOf(ids[i]), cases[i][0]);
});

test('worker inicia e para', async () => {
  const first = await ticketWithGateway('pending', 'approved');
  const stop = startGatewayWorker({ db: pool, intervalMs: 20 });
  await sleep(150);
  await stop();
  assert.equal(await statusOf(first), 'confirmed');
  const later = await ticketWithGateway('pending', 'approved');
  await sleep(100);
  assert.equal(await statusOf(later), 'pending');
});
