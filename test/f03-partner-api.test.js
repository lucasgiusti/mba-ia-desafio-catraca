import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { setupDb, resetDb, closeDb, createEvent, createTicket, userIdByEmail } from './helpers.js';

const KEY = 'catraca-parceiro-2026';
const VALID = { buyerEmail: 'ana@example.com', cardNumber: '4000000000000001' };

let app;
let orgA;
before(async () => {
  await setupDb();
  app = createApp();
});
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
});
after(closeDb);

const api = () => request(app);
const buy = (eventId, body = VALID) =>
  api().post(`/api/partner/events/${eventId}/purchases`).set('X-Api-Key', KEY).send(body);

async function count(eventId) {
  return (await query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId])).rows[0].n;
}

test('401 sem chave e com chave errada nas 3 rotas', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published' });
  const calls = [
    (k) => (k ? api().get('/api/partner/events').set('X-Api-Key', k) : api().get('/api/partner/events')),
    (k) => {
      const r = api().post(`/api/partner/events/${eventId}/purchases`);
      return (k ? r.set('X-Api-Key', k) : r).send(VALID);
    },
    (k) => (k ? api().get('/api/partner/tickets/tkt_qualquer').set('X-Api-Key', k) : api().get('/api/partner/tickets/tkt_qualquer')),
  ];
  for (const call of calls) {
    for (const key of [null, 'chave-errada', '']) {
      const res = await call(key);
      assert.equal(res.status, 401);
      assert.deepEqual(res.body, { error: 'unauthorized' });
    }
  }
  assert.equal(await count(eventId), 0);
});

test('401 vem antes de 422', async () => {
  const res = await api().post('/api/partner/events/evt_x/purchases')
    .set('Content-Type', 'application/json').send('{quebrado');
  assert.equal(res.status, 401);
  assert.deepEqual(res.body, { error: 'unauthorized' });
});

test('listagem só publicados com campos exatos', async () => {
  const pub = await createEvent({ organizerId: orgA, status: 'published', capacity: 2, priceCents: 10000,
    startsAt: new Date('2027-01-05T21:00:00-03:00') });
  await createEvent({ organizerId: orgA, status: 'draft' });
  await createEvent({ organizerId: orgA, status: 'cancelled' });
  const res = await api().get('/api/partner/events').set('X-Api-Key', KEY);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { id: pub, name: 'Evento Teste', startsAt: '2027-01-05T21:00:00-03:00', priceCents: 10000, availableSeats: 2 },
  ]);
});

test('compra válida 202', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 2 });
  const res = await buy(eventId);
  assert.equal(res.status, 202);
  assert.deepEqual(Object.keys(res.body).sort(), ['code', 'status', 'ticketId']);
  assert.equal(res.body.status, 'pending');
  assert.match(res.body.ticketId, /^tkt_/);
  assert.match(res.body.code, /^[A-Z0-9]{8}$/);
  const list = await api().get('/api/partner/events').set('X-Api-Key', KEY);
  assert.equal(list.body[0].availableSeats, 1);
  const { rows } = await query('SELECT channel, user_id, buyer_email FROM tickets WHERE id = $1', [res.body.ticketId]);
  assert.deepEqual(rows[0], { channel: 'partner', user_id: null, buyer_email: 'ana@example.com' });
});

test('422 para cada corpo inválido', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 2 });
  const bodies = [
    { buyerEmail: 'x@example.com', cardNumber: '123' },
    { cardNumber: '4000000000000001' },
    { buyerEmail: 'x@example.com' },
    { buyerEmail: 'nao-e-email', cardNumber: '4000000000000001' },
    { buyerEmail: 'x@example.com', cardNumber: 4000000000000001 },
    [],
  ];
  for (const body of bodies) {
    const res = await buy(eventId, body);
    assert.equal(res.status, 422, JSON.stringify(body));
    assert.deepEqual(res.body, { error: 'invalid_request' });
  }
  const broken = await api().post(`/api/partner/events/${eventId}/purchases`)
    .set('X-Api-Key', KEY).set('Content-Type', 'application/json').send('{quebrado');
  assert.equal(broken.status, 422);
  assert.deepEqual(broken.body, { error: 'invalid_request' });
  assert.equal(await count(eventId), 0);
});

test('422 antes de 404', async () => {
  const res = await buy('evt_inexistente', { buyerEmail: 'x@example.com', cardNumber: '123' });
  assert.equal(res.status, 422);
  assert.deepEqual(res.body, { error: 'invalid_request' });
});

test('404 inexistente e rascunho', async () => {
  const draft = await createEvent({ organizerId: orgA, status: 'draft' });
  const cancelled = await createEvent({ organizerId: orgA, status: 'cancelled' });
  for (const eventId of ['evt_inexistente', draft, cancelled]) {
    const res = await buy(eventId);
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'event_not_available' });
  }
  assert.equal((await query('SELECT count(*)::int AS n FROM tickets')).rows[0].n, 0);
});

test('409 sem vaga', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 1 });
  assert.equal((await buy(eventId)).status, 202);
  const res = await buy(eventId);
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: 'sold_out' });
  assert.equal(await count(eventId), 1);
});

test('consulta de ingresso', async () => {
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const participant = await userIdByEmail('participante@catraca.dev');
  const storefront = await createTicket({ eventId, status: 'confirmed', channel: 'storefront', userId: participant, code: 'VITRINE1' });
  const partner = (await buy(eventId)).body;

  const a = await api().get(`/api/partner/tickets/${storefront}`).set('X-Api-Key', KEY);
  assert.equal(a.status, 200);
  assert.deepEqual(a.body, { ticketId: storefront, code: 'VITRINE1', eventId, status: 'confirmed', checkedIn: false });

  const b = await api().get(`/api/partner/tickets/${partner.ticketId}`).set('X-Api-Key', KEY);
  assert.equal(b.status, 200);
  assert.deepEqual(b.body, { ticketId: partner.ticketId, code: partner.code, eventId, status: 'pending', checkedIn: false });

  const c = await api().get('/api/partner/tickets/tkt_inexistente').set('X-Api-Key', KEY);
  assert.equal(c.status, 404);
  assert.deepEqual(c.body, { error: 'ticket_not_found' });
});
