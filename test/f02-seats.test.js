import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { getSeats } from '../src/events/seats.js';
import { listOnSaleEvents } from '../src/events/repository.js';
import { setupDb, resetDb, closeDb, createEvent, createTicket, userIdByEmail } from './helpers.js';

let orgA;
before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
});
after(closeDb);

async function eventWithFourTickets(status = 'published') {
  const eventId = await createEvent({ organizerId: orgA, capacity: 5, status });
  for (const s of ['pending', 'confirmed', 'declined', 'refunded']) await createTicket({ eventId, status: s });
  return eventId;
}

test('F02 vagas: lotação 5 com pending, confirmed, declined e refunded → ocupadas 2, disponíveis 3', async () => {
  const eventId = await eventWithFourTickets();
  assert.deepEqual(await getSeats(pool, eventId), { capacity: 5, occupied: 2, available: 3 });
});

test('F02 vagas: evento cancelado → disponíveis 0', async () => {
  const eventId = await eventWithFourTickets();
  await query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [eventId]);
  const seats = await getSeats(pool, eventId);
  assert.equal(seats.available, 0);
  assert.equal(seats.occupied, 2);
});

test('F02 vagas: evento sem ingressos → ocupadas 0; inexistente → null', async () => {
  const eventId = await createEvent({ organizerId: orgA, capacity: 4 });
  assert.deepEqual(await getSeats(pool, eventId), { capacity: 4, occupied: 0, available: 4 });
  assert.equal(await getSeats(pool, 'evt_naoexiste'), null);
});

test('F02 vagas: listOnSaleEvents traz só publicados', async () => {
  await createEvent({ organizerId: orgA, name: 'Rascunho', status: 'draft' });
  await createEvent({ organizerId: orgA, name: 'Cancelado', status: 'cancelled' });
  const pub = await eventWithFourTickets('published');
  const list = await listOnSaleEvents(pool);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, pub);
  assert.equal(list[0].available, 3);
  assert.equal(list[0].priceCents, 10000);
  assert.ok(list[0].startsAt instanceof Date);
});
