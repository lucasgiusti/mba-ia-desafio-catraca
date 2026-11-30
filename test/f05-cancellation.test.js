// F05 Cancelamento: rota, serviço, guardas e interação com compra e worker do gateway.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { pool, query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { resolveDueTickets } from '../src/sales/gateway-worker.js';
import { setupDb, resetDb, closeDb, agent, loginAs, createEvent, createTicket, userIdByEmail } from './helpers.js';

const KEY = 'catraca-parceiro-2026';
const PASSWORD = 'catraca123';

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

async function as(email) {
  const ag = agent();
  await loginAs(ag, email, PASSWORD);
  return ag;
}

const eventStatus = async (id) => (await query('SELECT status FROM events WHERE id = $1', [id])).rows[0].status;
const ticketStatus = async (id) => (await query('SELECT status FROM tickets WHERE id = $1', [id])).rows[0].status;
const cancel = (ag, id) => ag.post(`/organizador/eventos/${id}/cancelar`).type('form').send({});

test('cancela evento publicado e encerra ingressos', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const ok = await createTicket({ eventId: id, status: 'confirmed' });
  const pend = await createTicket({ eventId: id, status: 'pending' });
  const dec = await createTicket({ eventId: id, status: 'declined' });
  const res = await cancel(await as('org.a@catraca.dev'), id);
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, `/organizador/eventos/${id}`);
  assert.equal(await eventStatus(id), 'cancelled');
  assert.equal(await ticketStatus(ok), 'refunded');
  assert.equal(await ticketStatus(pend), 'cancelled');
  assert.equal(await ticketStatus(dec), 'declined');
});

test('novo cancelamento é rejeitado', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published' });
  const ag = await as('org.a@catraca.dev');
  assert.equal((await cancel(ag, id)).status, 303);
  const res = await cancel(ag, id);
  assert.equal(res.status, 409);
  assert.match(res.text, /Evento cancelado não pode ser alterado/);
  assert.equal(await eventStatus(id), 'cancelled');
});

test('cancelamento de rascunho é rejeitado', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'draft' });
  const res = await cancel(await as('org.a@catraca.dev'), id);
  assert.equal(res.status, 409);
  assert.match(res.text, /Só evento publicado pode ser cancelado/);
  assert.equal(await eventStatus(id), 'draft');
});

test('outro organizador recebe 404', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', name: 'Show Exclusivo A' });
  const res = await cancel(await as('org.b@catraca.dev'), id);
  assert.equal(res.status, 404);
  assert.doesNotMatch(res.text, /Show Exclusivo A/);
  assert.equal(await eventStatus(id), 'published');
  assert.match((await request(app).get('/')).text, /Show Exclusivo A/);
});

test('participante recebe 403 e visitante é redirecionado', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published' });
  const anon = await request(app).post(`/organizador/eventos/${id}/cancelar`);
  assert.equal(anon.status, 302);
  assert.equal(anon.headers.location, '/entrar');
  const part = await cancel(await as('participante@catraca.dev'), id);
  assert.equal(part.status, 403);
  assert.equal(await eventStatus(id), 'published');
});

test('resposta tardia do gateway não altera cancelado', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published' });
  const aprova = await createTicket({ eventId: id, status: 'pending' });
  const recusa = await createTicket({ eventId: id, status: 'pending' });
  await query(`UPDATE tickets SET gateway_outcome = 'approved', gateway_resolve_at = now() - interval '1 second' WHERE id = $1`, [aprova]);
  await query(`UPDATE tickets SET gateway_outcome = 'declined', gateway_resolve_at = now() - interval '1 second' WHERE id = $1`, [recusa]);
  assert.equal((await cancel(await as('org.a@catraca.dev'), id)).status, 303);
  assert.equal(await resolveDueTickets(pool), 0);
  assert.equal(await ticketStatus(aprova), 'cancelled');
  assert.equal(await ticketStatus(recusa), 'cancelled');
});

test('evento cancelado some da vitrine e da API e recusa compra', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', name: 'Show Que Vai Cancelar' });
  assert.equal((await cancel(await as('org.a@catraca.dev'), id)).status, 303);
  assert.doesNotMatch((await request(app).get('/')).text, /Show Que Vai Cancelar/);
  assert.doesNotMatch((await (await as('participante@catraca.dev')).get('/')).text, /Show Que Vai Cancelar/);
  const list = await request(app).get('/api/partner/events').set('X-Api-Key', KEY);
  assert.equal(list.status, 200);
  assert.ok(!JSON.stringify(list.body).includes(id));
  const buy = await request(app)
    .post(`/api/partner/events/${id}/purchases`)
    .set('X-Api-Key', KEY)
    .send({ buyerEmail: 'pos@example.com', cardNumber: '4000000000000001' });
  assert.equal(buy.status, 404);
  assert.deepEqual(buy.body, { error: 'event_not_available' });
  const { rows } = await query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [id]);
  assert.equal(rows[0].n, 0);
});

test('cancelamento concorrente com compras não deixa ingresso pending', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 20 });
  const ag = await as('org.a@catraca.dev');
  const buys = Array.from({ length: 10 }, (_, i) =>
    request(app)
      .post(`/api/partner/events/${id}/purchases`)
      .set('X-Api-Key', KEY)
      .send({ buyerEmail: `c${i}@example.com`, cardNumber: '4000000000000001' }),
  );
  const [cancelRes, ...buyRes] = await Promise.all([cancel(ag, id), ...buys]);
  assert.equal(cancelRes.status, 303);
  for (const r of buyRes) {
    assert.ok(r.status === 202 || r.status === 404, `status inesperado ${r.status}`);
    if (r.status === 404) assert.deepEqual(r.body, { error: 'event_not_available' });
  }
  const { rows } = await query(
    `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [id],
  );
  assert.equal(rows[0].n, 0);
  const after = await request(app)
    .post(`/api/partner/events/${id}/purchases`)
    .set('X-Api-Key', KEY)
    .send({ buyerEmail: 'depois@example.com', cardNumber: '4000000000000001' });
  assert.deepEqual(after.body, { error: 'event_not_available' });
});

test('página de gestão de publicado mostra Cancelar evento; rascunho não', async () => {
  const pub = await createEvent({ organizerId: orgA, status: 'published' });
  const draft = await createEvent({ organizerId: orgA, status: 'draft' });
  const ag = await as('org.a@catraca.dev');
  const pubPage = await ag.get(`/organizador/eventos/${pub}`);
  assert.match(pubPage.text, /Cancelar evento/);
  assert.match(pubPage.text, new RegExp(`action="/organizador/eventos/${pub}/cancelar"`));
  const draftPage = await ag.get(`/organizador/eventos/${draft}`);
  assert.match(draftPage.text, /Publicar/);
  assert.doesNotMatch(draftPage.text, /Cancelar evento/);
});

test('página de evento cancelado não tem edição, Publicar nem Cancelar evento', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', name: 'Show Cancelado X' });
  const ag = await as('org.a@catraca.dev');
  await cancel(ag, id);
  const page = await ag.get(`/organizador/eventos/${id}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Cancelado/);
  assert.doesNotMatch(page.text, /\/editar"/);
  assert.doesNotMatch(page.text, /Publicar/);
  assert.doesNotMatch(page.text, /Cancelar evento/);
  const list = await ag.get('/organizador');
  assert.match(list.text, new RegExp(`data-event-id="${id}">\\s*<td>Show Cancelado X</td>[\\s\\S]*?<td>Cancelado</td>`));
});

test('edição de evento cancelado é rejeitada', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', name: 'Original' });
  const ag = await as('org.a@catraca.dev');
  await cancel(ag, id);
  const cols = 'SELECT name, venue, starts_at, capacity, price_cents, status FROM events WHERE id = $1';
  const before = (await query(cols, [id])).rows[0];
  const future = new Date(Date.now() + 40 * 24 * 3600 * 1000);
  const startsAt = new Date(future.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 16);
  const res = await ag
    .post(`/organizador/eventos/${id}/editar`)
    .type('form')
    .send({ name: 'Nome Novo', venue: 'Outro Lugar', startsAt, capacity: '10', price: '80,00' });
  assert.equal(res.status, 409);
  assert.match(res.text, /Evento cancelado não pode ser alterado/);
  assert.deepEqual((await query(cols, [id])).rows[0], before);
});

test('publicação de evento cancelado é rejeitada', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published' });
  const ag = await as('org.a@catraca.dev');
  await cancel(ag, id);
  const res = await ag.post(`/organizador/eventos/${id}/publicar`).type('form').send({});
  assert.equal(res.status, 409);
  assert.match(res.text, /Evento cancelado não pode ser alterado/);
  assert.equal(await eventStatus(id), 'cancelled');
});
