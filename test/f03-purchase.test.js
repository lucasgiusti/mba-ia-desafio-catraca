import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { purchaseTicket } from '../src/sales/purchase.js';
import { PurchaseError } from '../src/sales/errors.js';
import { findTicketById } from '../src/sales/tickets.js';
import { getSeats } from '../src/events/seats.js';
import { setupDb, resetDb, closeDb, createEvent, createTicket, userIdByEmail } from './helpers.js';

let orgA;
before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
});
after(closeDb);

const CARD = '4000000000000001';

function buy(eventId, extra = {}) {
  return purchaseTicket({ eventId, buyerEmail: 'ana@example.com', cardNumber: CARD, userId: null, channel: 'partner', ...extra });
}

async function count(eventId) {
  const { rows } = await query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId]);
  return rows[0].n;
}

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (err) => err instanceof PurchaseError && err.code === code);
}

test('cria ingresso pendente com preço vigente', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', priceCents: 10000 });
  const res = await buy(eventId);
  assert.equal(res.status, 'pending');
  assert.match(res.ticketId, /^tkt_[a-z0-9]{12}$/);
  const { rows } = await query('SELECT * FROM tickets WHERE id = $1', [res.ticketId]);
  const t = rows[0];
  assert.equal(t.status, 'pending');
  assert.equal(t.price_cents, 10000);
  assert.equal(t.channel, 'partner');
  assert.equal(t.user_id, null);
  assert.equal(t.code, res.code);
  assert.equal(t.gateway_outcome, 'approved');
  assert.ok(t.gateway_resolve_at instanceof Date);
  assert.deepEqual(await findTicketById(pool, res.ticketId), {
    id: res.ticketId, code: res.code, eventId, status: 'pending', checkedIn: false,
  });
  assert.equal(await findTicketById(pool, 'tkt_inexistente'), null);
});

test('preço pago não muda com o preço do evento', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 5, priceCents: 10000 });
  const first = await buy(eventId);
  await query('UPDATE events SET price_cents = 15000 WHERE id = $1', [eventId]);
  const second = await buy(eventId);
  const price = async (id) => (await query('SELECT price_cents FROM tickets WHERE id = $1', [id])).rows[0].price_cents;
  assert.equal(await price(first.ticketId), 10000);
  assert.equal(await price(second.ticketId), 15000);
});

test('cartão inválido não cria ingresso', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published' });
  for (const cardNumber of ['123', '400000000000001', '40000000000000ab', undefined]) {
    await rejectsWith(buy(eventId, { cardNumber }), 'invalid_card');
  }
  assert.equal(await count(eventId), 0);
});

test('evento inexistente, rascunho ou cancelado', async () => {
  const draft = await createEvent({ organizerId: orgA, status: 'draft' });
  const cancelled = await createEvent({ organizerId: orgA, status: 'cancelled' });
  for (const eventId of ['evt_inexistente', draft, cancelled]) {
    await rejectsWith(buy(eventId), 'event_not_available');
  }
  const { rows } = await query('SELECT count(*)::int AS n FROM tickets');
  assert.equal(rows[0].n, 0);
});

test('sem vaga recusa', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 1 });
  await createTicket({ eventId, status: 'pending' });
  await rejectsWith(buy(eventId), 'sold_out');
  assert.equal(await count(eventId), 1);
});

test('declined e refunded não ocupam vaga', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 1 });
  await createTicket({ eventId, status: 'declined' });
  await createTicket({ eventId, status: 'refunded' });
  const res = await buy(eventId);
  assert.equal(res.status, 'pending');
  assert.equal((await getSeats(pool, eventId)).available, 0);
});

test('código tem 8 caracteres e é único', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 200 });
  const codes = [];
  for (let i = 0; i < 200; i += 1) codes.push((await buy(eventId)).code);
  for (const c of codes) assert.match(c, /^[A-Z0-9]{8}$/);
  assert.equal(new Set(codes).size, 200);
});

test('colisão de código é refeita', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  await createTicket({ eventId, status: 'confirmed', code: 'DUPLICAD' });
  const seq = ['DUPLICAD', 'NOVO0001'];
  const res = await purchaseTicket(
    { eventId, buyerEmail: 'ana@example.com', cardNumber: CARD, userId: null, channel: 'partner' },
    { codeGenerator: () => seq.shift() },
  );
  assert.equal(res.code, 'NOVO0001');
  assert.equal(await count(eventId), 2);
});
