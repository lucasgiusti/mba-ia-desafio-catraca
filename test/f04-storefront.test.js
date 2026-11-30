import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { purchaseTicket } from '../src/sales/purchase.js';
import { resolveDueTickets } from '../src/sales/gateway-worker.js';
import { decideOffer } from '../src/storefront/offer.js';
import { statusLabel } from '../src/storefront/status-labels.js';
import { setupDb, resetDb, closeDb, agent, loginAs, createEvent, createTicket, createUser, userIdByEmail } from './helpers.js';

const PARTICIPANT = 'participante@catraca.dev';
const ORG = 'org.a@catraca.dev';
const PASS = 'catraca123';

let orgA;
before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail(ORG);
});
after(closeDb);

async function as(email) {
  const ag = agent();
  if (email) await loginAs(ag, email, PASS);
  return ag;
}

// Trecho do HTML do cartão de um evento na vitrine.
function card(html, eventId) {
  const start = html.indexOf(`data-event-id="${eventId}"`);
  assert.ok(start >= 0, `evento ${eventId} não está na vitrine`);
  return html.slice(start, html.indexOf('</article>', start));
}

test('decideOffer e rótulos de status', () => {
  assert.equal(decideOffer(1, { role: 'participant' }), 'form');
  assert.equal(decideOffer(1, null), 'login');
  assert.equal(decideOffer(1, { role: 'organizer' }), 'none');
  for (const user of [null, { role: 'participant' }, { role: 'organizer' }]) assert.equal(decideOffer(0, user), 'sold_out');
  assert.deepEqual(
    ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'].map(statusLabel),
    ['pendente', 'confirmado', 'recusado', 'cancelado', 'estornado'],
  );
});

test('vitrine mostra formulário para participante com vaga', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const res = await (await as(PARTICIPANT)).get('/');
  const c = card(res.text, id);
  assert.match(c, /Número do cartão/);
  assert.match(c, /name="cardNumber"/);
  assert.match(c, />Comprar</);
  assert.match(c, new RegExp(`action="/eventos/${id}/comprar"`));
});

test('vitrine mostra "Entre para comprar" ao visitante', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const c = card((await (await as(null)).get('/')).text, id);
  assert.match(c, /<a href="\/entrar">Entre para comprar<\/a>/);
  assert.doesNotMatch(c, /cardNumber|Número do cartão/);
});

test('vitrine não mostra formulário ao organizador', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const c = card((await (await as(ORG)).get('/')).text, id);
  assert.doesNotMatch(c, /cardNumber|Número do cartão|Entre para comprar/);
});

test('vitrine mostra esgotado sem vaga', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 1 });
  await createTicket({ eventId: id, status: 'pending' });
  for (const who of [PARTICIPANT, null, ORG]) {
    const c = card((await (await as(who)).get('/')).text, id);
    assert.match(c, /Ingressos esgotados/);
    assert.doesNotMatch(c, /cardNumber|Número do cartão/);
  }
});

async function tickets(eventId) {
  return (await query('SELECT * FROM tickets WHERE event_id = $1', [eventId])).rows;
}
const buy = (ag, eventId, cardNumber) => ag.post(`/eventos/${eventId}/comprar`).type('form').send({ cardNumber });

test('compra aceita redireciona e cria ingresso pendente', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5, priceCents: 2000 });
  const res = await buy(await as(PARTICIPANT), id, '4000000000000001');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/meus-ingressos');
  const rows = await tickets(id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].channel, 'storefront');
  assert.equal(rows[0].user_id, await userIdByEmail(PARTICIPANT));
  assert.equal(rows[0].buyer_email, PARTICIPANT);
  assert.equal(rows[0].price_cents, 2000);
  assert.match(rows[0].code, /^[A-Z0-9]{8}$/);
});

test('compra sem sessão redireciona para /entrar', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const res = await buy(await as(null), id, '4000000000000001');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/entrar');
  assert.equal((await tickets(id)).length, 0);
});

test('compra de organizador é recusada', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const res = await buy(await as(ORG), id, '4000000000000001');
  assert.equal(res.status, 403);
  assert.doesNotMatch(res.text, /cardNumber/);
  assert.equal((await tickets(id)).length, 0);
});

test('cartão de 15 dígitos e com letras é rejeitado', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  const ag = await as(PARTICIPANT);
  for (const cardNumber of ['400000000000001', '40000000000000AB', '']) {
    const res = await buy(ag, id, cardNumber);
    assert.equal(res.status, 422);
    assert.match(res.text, /role="alert">O número do cartão deve ter 16 dígitos/);
  }
  assert.equal((await tickets(id)).length, 0);
});

test('compra em evento esgotado', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 1 });
  await createTicket({ eventId: id, status: 'confirmed' });
  const res = await buy(await as(PARTICIPANT), id, '4000000000000001');
  assert.equal(res.status, 409);
  assert.match(res.text, /role="alert">Ingressos esgotados/);
  assert.equal((await tickets(id)).length, 1);
});

test('compra em evento em rascunho, cancelado ou inexistente', async () => {
  const ag = await as(PARTICIPANT);
  for (const status of ['draft', 'cancelled']) {
    const id = await createEvent({ organizerId: orgA, status, capacity: 5 });
    const res = await buy(ag, id, '4000000000000001');
    assert.equal(res.status, 404);
    assert.match(res.text, /role="alert">Evento indisponível/);
    assert.equal((await tickets(id)).length, 0);
  }
  assert.equal((await buy(ag, 'evt_inexistente0', '4000000000000001')).status, 404);
});

test('corrida de vitrine respeita a lotação', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 1 });
  const agents = [];
  for (let i = 0; i < 10; i += 1) {
    const u = await createUser();
    const ag = agent();
    await loginAs(ag, u.email, u.password);
    agents.push(ag);
  }
  const results = await Promise.all(agents.map((ag) => buy(ag, id, '4000000000000001')));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [302, ...Array(9).fill(409)]);
  assert.equal((await tickets(id)).length, 1);
});

test('meus ingressos lista só a conta logada', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Jazz no Porão', status: 'published', capacity: 10 });
  const me = await userIdByEmail(PARTICIPANT);
  const other = await createUser();
  await createTicket({ eventId: id, status: 'pending', userId: me, channel: 'storefront', buyerEmail: PARTICIPANT, code: 'MINE0001' });
  await createTicket({ eventId: id, status: 'pending', userId: other.id, channel: 'storefront', buyerEmail: other.email, code: 'OTHR0001' });
  await purchaseTicket({ eventId: id, buyerEmail: PARTICIPANT, cardNumber: '4000000000000001', channel: 'partner' });
  const apiCode = (await query("SELECT code FROM tickets WHERE channel = 'partner'")).rows[0].code;
  const res = await (await as(PARTICIPANT)).get('/meus-ingressos');
  assert.equal(res.status, 200);
  assert.match(res.text, /<td>Jazz no Porão<\/td><td>pendente<\/td><td>MINE0001<\/td>/);
  assert.doesNotMatch(res.text, /OTHR0001/);
  assert.ok(!res.text.includes(apiCode));
});

test('meus ingressos exibe rótulos de status e lista vazia', async () => {
  const fresh = await createUser();
  const empty = agent();
  await loginAs(empty, fresh.email, fresh.password);
  assert.match((await empty.get('/meus-ingressos')).text, /Você ainda não tem ingressos\./);
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 10 });
  const me = await userIdByEmail(PARTICIPANT);
  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    await createTicket({ eventId: id, status, userId: me, channel: 'storefront', buyerEmail: PARTICIPANT });
  }
  const text = (await (await as(PARTICIPANT)).get('/meus-ingressos')).text;
  for (const label of ['pendente', 'confirmado', 'recusado', 'cancelado', 'estornado']) {
    assert.match(text, new RegExp(`<td>${label}</td>`));
  }
});

test('status muda após o gateway', async () => {
  const ok = await createEvent({ organizerId: orgA, name: 'Aprovado', status: 'published', capacity: 5 });
  const no = await createEvent({ organizerId: orgA, name: 'Recusado', status: 'published', capacity: 5 });
  const ag = await as(PARTICIPANT);
  assert.equal((await buy(ag, ok, '4000000000000001')).status, 302);
  assert.equal((await buy(ag, no, '4000000000000002')).status, 302);
  await query("UPDATE tickets SET gateway_resolve_at = now() - interval '1 second'");
  await resolveDueTickets();
  const text = (await ag.get('/meus-ingressos')).text;
  assert.match(text, /<td>Aprovado<\/td><td>confirmado<\/td>/);
  assert.match(text, /<td>Recusado<\/td><td>recusado<\/td>/);
});

test('meus ingressos sem sessão', async () => {
  const res = await (await as(null)).get('/meus-ingressos');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/entrar');
});
