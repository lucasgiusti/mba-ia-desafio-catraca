// F06 Check-in: ordem de R10, normalização do código, PRG, isolamento e concorrência.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { setupDb, resetDb, closeDb, agent, loginAs, createEvent, createTicket, userIdByEmail } from './helpers.js';
import { CHECKIN_MESSAGES } from '../src/checkin/messages.js';

const PASSWORD = 'catraca123';
const MESSAGES = Object.values(CHECKIN_MESSAGES);

let app;
let orgA;
let orgB;
before(async () => {
  await setupDb();
  app = createApp();
});
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
  orgB = await userIdByEmail('org.b@catraca.dev');
});
after(closeDb);

async function as(email) {
  const ag = agent();
  await loginAs(ag, email, PASSWORD);
  return ag;
}

const codeOf = async (id) => (await query('SELECT code FROM tickets WHERE id = $1', [id])).rows[0].code;
const checkedIn = async (id) => (await query('SELECT checked_in FROM tickets WHERE id = $1', [id])).rows[0].checked_in;

// Envia o check-in, confere o 303 e devolve a mensagem exibida na página de gestão seguinte.
async function checkin(ag, eventId, code) {
  const res = await ag.post(`/organizador/eventos/${eventId}/checkin`).type('form').send({ code });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, `/organizador/eventos/${eventId}`);
  const page = await ag.get(res.headers.location);
  assert.equal(page.status, 200);
  const shown = MESSAGES.filter((m) => page.text.includes(`role="status">${m}</p>`));
  assert.equal(shown.length, 1, `esperava exatamente uma mensagem, veio: ${shown.join(' | ')}`);
  return shown[0];
}

async function setup({ eventStatus = 'published' } = {}) {
  const ag = await as('org.a@catraca.dev');
  const eventId = await createEvent({ organizerId: orgA, status: 'published', capacity: 10, name: 'Show do Check-in' });
  if (eventStatus === 'cancelled') await query("UPDATE events SET status = 'cancelled' WHERE id = $1", [eventId]);
  return { ag, eventId };
}

test('check-in: ingresso confirmado sem check-in → Entrada liberada', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Entrada liberada');
  assert.equal(await checkedIn(t), true);
});

test('check-in: mesmo código de novo → Ingresso já utilizado', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId });
  const code = await codeOf(t);
  assert.equal(await checkin(ag, eventId, code), 'Entrada liberada');
  assert.equal(await checkin(ag, eventId, code), 'Ingresso já utilizado');
  assert.equal(await checkedIn(t), true);
});

test('check-in: ingresso pending → Ingresso não confirmado', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId, status: 'pending' });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Ingresso não confirmado');
  assert.equal(await checkedIn(t), false);
});

test('check-in: ingresso declined → Ingresso não confirmado', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId, status: 'declined' });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Ingresso não confirmado');
  assert.equal(await checkedIn(t), false);
});

test('check-in: código inexistente → Ingresso inválido para este evento', async () => {
  const { ag, eventId } = await setup();
  assert.equal(await checkin(ag, eventId, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
  assert.equal((await query("SELECT count(*)::int AS n FROM tickets WHERE code = 'ZZZZZZZZ'")).rows[0].n, 0);
});

test('check-in: código vazio → Ingresso inválido para este evento', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId });
  assert.equal(await checkin(ag, eventId, ''), 'Ingresso inválido para este evento');
  assert.equal(await checkin(ag, eventId, '   '), 'Ingresso inválido para este evento');
  assert.equal(await checkedIn(t), false);
});

test('check-in: ingresso de outro evento → Ingresso inválido para este evento', async () => {
  const { ag, eventId } = await setup();
  const other = await createEvent({ organizerId: orgB, status: 'published' });
  const t = await createTicket({ eventId: other });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Ingresso inválido para este evento');
  assert.equal(await checkedIn(t), false);
});

test('check-in: espaços nas pontas são desconsiderados', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId });
  assert.equal(await checkin(ag, eventId, `  ${await codeOf(t)}  `), 'Entrada liberada');
  assert.equal(await checkedIn(t), true);
});

test('check-in: o código é comparado exatamente (maiúsculas e minúsculas diferem)', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId, code: 'VITRINE1', channel: 'storefront' });
  assert.equal(await checkin(ag, eventId, 'vitrine1'), 'Ingresso inválido para este evento');
  assert.equal(await checkedIn(t), false);
});

test('check-in: canal storefront e partner têm o mesmo resultado', async () => {
  const { ag, eventId } = await setup();
  const participant = await userIdByEmail('participante@catraca.dev');
  const vit = await createTicket({ eventId, channel: 'storefront', userId: participant, buyerEmail: 'participante@catraca.dev' });
  const api = await createTicket({ eventId, channel: 'partner' });
  assert.equal(await checkin(ag, eventId, await codeOf(vit)), 'Entrada liberada');
  assert.equal(await checkin(ag, eventId, await codeOf(api)), 'Entrada liberada');
  assert.equal(await checkedIn(vit), true);
  assert.equal(await checkedIn(api), true);
});

test('ordem R10: ingresso de outro evento em evento cancelado → Ingresso inválido para este evento', async () => {
  const { ag, eventId } = await setup({ eventStatus: 'cancelled' });
  const other = await createEvent({ organizerId: orgA, status: 'cancelled' });
  const t = await createTicket({ eventId: other, status: 'refunded' });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Ingresso inválido para este evento');
  assert.equal(await checkin(ag, eventId, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
});

test('ordem R10: ingresso com check-in em evento cancelado → Evento cancelado', async () => {
  const { ag, eventId } = await setup({ eventStatus: 'cancelled' });
  const t = await createTicket({ eventId, status: 'refunded', checkedIn: true });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Evento cancelado');
});

test('ordem R10: ingresso refunded → Evento cancelado', async () => {
  const { ag, eventId } = await setup({ eventStatus: 'cancelled' });
  const t = await createTicket({ eventId, status: 'refunded' });
  const c = await createTicket({ eventId, status: 'cancelled' });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Evento cancelado');
  assert.equal(await checkin(ag, eventId, await codeOf(c)), 'Evento cancelado');
  assert.equal(await checkedIn(t), false);
});

test('ordem R10: ingresso pending → Ingresso não confirmado', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId, status: 'pending', checkedIn: false });
  assert.equal(await checkin(ag, eventId, await codeOf(t)), 'Ingresso não confirmado');
});

test('check-in: envios simultâneos do mesmo código marcam uma única vez', async () => {
  const { eventId } = await setup();
  const t = await createTicket({ eventId });
  const code = await codeOf(t);
  const ags = [await as('org.a@catraca.dev'), await as('org.a@catraca.dev')];
  const posts = await Promise.all(
    ags.map((ag) => ag.post(`/organizador/eventos/${eventId}/checkin`).type('form').send({ code })),
  );
  const shown = [];
  for (const [i, res] of posts.entries()) {
    assert.equal(res.status, 303);
    const page = await ags[i].get(res.headers.location);
    shown.push(MESSAGES.find((m) => page.text.includes(`role="status">${m}</p>`)));
  }
  assert.deepEqual(shown.sort(), ['Entrada liberada', 'Ingresso já utilizado']);
  assert.equal(await checkedIn(t), true);
});

test('check-in: a mensagem aparece acima do campo e recarregar não a repete', async () => {
  const { ag, eventId } = await setup();
  const t = await createTicket({ eventId });
  const res = await ag.post(`/organizador/eventos/${eventId}/checkin`).type('form').send({ code: await codeOf(t) });
  const page = await ag.get(res.headers.location);
  const msg = page.text.indexOf('Entrada liberada');
  assert.ok(msg > 0 && msg < page.text.indexOf('Código do ingresso'));
  assert.match(page.text, /Fazer check-in/);
  const reload = await ag.get(`/organizador/eventos/${eventId}`);
  assert.doesNotMatch(reload.text, /Entrada liberada/);
});

test('check-in: campo disponível em evento cancelado', async () => {
  const { ag, eventId } = await setup({ eventStatus: 'cancelled' });
  const page = await ag.get(`/organizador/eventos/${eventId}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Código do ingresso/);
  assert.match(page.text, /Fazer check-in/);
});

test('isolamento: organizador B recebe 404 no check-in de evento de A', async () => {
  const { eventId } = await setup();
  const t = await createTicket({ eventId });
  const res = await (await as('org.b@catraca.dev'))
    .post(`/organizador/eventos/${eventId}/checkin`).type('form').send({ code: await codeOf(t) });
  assert.equal(res.status, 404);
  assert.doesNotMatch(res.text, /Show do Check-in/);
  assert.equal(await checkedIn(t), false);
});

test('acesso: participante 403 e visitante redirecionado no check-in', async () => {
  const { eventId } = await setup();
  const t = await createTicket({ eventId });
  const code = await codeOf(t);
  const anon = await request(app).post(`/organizador/eventos/${eventId}/checkin`).type('form').send({ code });
  assert.equal(anon.status, 302);
  assert.equal(anon.headers.location, '/entrar');
  const part = await (await as('participante@catraca.dev'))
    .post(`/organizador/eventos/${eventId}/checkin`).type('form').send({ code });
  assert.equal(part.status, 403);
  assert.doesNotMatch(part.text, /Show do Check-in/);
  assert.equal(await checkedIn(t), false);
});
