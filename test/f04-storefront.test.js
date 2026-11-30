import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../src/seed.js';
import { decideOffer } from '../src/storefront/offer.js';
import { statusLabel } from '../src/storefront/status-labels.js';
import { setupDb, resetDb, closeDb, agent, loginAs, createEvent, createTicket, userIdByEmail } from './helpers.js';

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
