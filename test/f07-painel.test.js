// F07 Painel: contagens por status, vagas, receita com preço gravado e exibição na página de gestão.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { seed } from '../src/seed.js';
import { getDashboard } from '../src/dashboard/dashboard.js';
import { formatBRL } from '../src/dashboard/format.js';
import { setupDb, resetDb, closeDb, agent, loginAs, createEvent, createTicket, userIdByEmail } from './helpers.js';

const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const KEYS = ['confirmados', 'pendentes', 'checkins', 'vagas', 'receita', 'estornados'];

async function as(email) {
  const ag = agent();
  await loginAs(ag, email, 'catraca123');
  return ag;
}

const cell = (html, key) => html.match(new RegExp(`data-painel="${key}">([^<]*)<`))?.[1];

let orgA;
before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
});
after(closeDb);

test('painel conta confirmados, pendentes, check-ins, receita e estornados (F07-AC03)', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 10 });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 10000, checkedIn: true });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 15000 });
  await createTicket({ eventId: id, status: 'pending', priceCents: 10000 });
  await createTicket({ eventId: id, status: 'declined', priceCents: 10000 });
  await createTicket({ eventId: id, status: 'refunded', priceCents: 10000 });
  await createTicket({ eventId: id, status: 'cancelled', priceCents: 10000 });
  const d = await getDashboard(pool, id);
  assert.equal(d.confirmed, 2);
  assert.equal(d.pending, 1);
  assert.equal(d.checkins, 1);
  assert.equal(d.availableSeats, 7);
  assert.equal(d.revenueCents, 25000);
  assert.equal(formatBRL(d.revenueCents), 'R$ 250,00');
  assert.equal(d.refunded, 1);
});

test('painel de evento sem compras', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  assert.deepEqual(await getDashboard(pool, id), {
    confirmed: 0, pending: 0, checkins: 0, availableSeats: 5, revenueCents: 0, refunded: 0,
  });
});

test('painel de evento cancelado tem vagas zero e receita sem estorno', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'cancelled', capacity: 5 });
  await createTicket({ eventId: id, status: 'refunded', priceCents: 5000 });
  await createTicket({ eventId: id, status: 'cancelled', priceCents: 5000 });
  const d = await getDashboard(pool, id);
  assert.equal(d.availableSeats, 0);
  assert.equal(formatBRL(d.revenueCents), 'R$ 0,00');
  assert.equal(d.refunded, 1);
  assert.equal(d.confirmed, 0);
  assert.equal(d.pending, 0);
});

test('painel soma vitrine e API igualmente', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5, priceCents: 2000 });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 2000, channel: 'storefront' });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 2000, channel: 'partner' });
  const d = await getDashboard(pool, id);
  assert.equal(d.confirmed, 2);
  assert.equal(d.availableSeats, 3);
  assert.equal(formatBRL(d.revenueCents), 'R$ 40,00');
});

test('painel usa o preço gravado em cada ingresso', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 3, priceCents: 15000 });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 10000 });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 10000 });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 15000 });
  const d = await getDashboard(pool, id);
  assert.equal(formatBRL(d.revenueCents), 'R$ 350,00');
  assert.equal(d.availableSeats, 0);
});

test('formatBRL formata centavos em reais', () => {
  assert.equal(formatBRL(0), 'R$ 0,00');
  assert.equal(formatBRL(5), 'R$ 0,05');
  assert.equal(formatBRL(35000), 'R$ 350,00');
  assert.equal(formatBRL(125000), 'R$ 1.250,00');
  assert.equal(formatBRL(100000000), 'R$ 1.000.000,00');
});

test('página de gestão exibe os 6 rótulos do painel', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5, priceCents: 2000 });
  const res = await (await as('org.a@catraca.dev')).get(`/organizador/eventos/${id}`);
  assert.equal(res.status, 200);
  for (const label of LABELS) assert.match(res.text, new RegExp(`<dt>${label}</dt>`));
  assert.deepEqual(KEYS.map((k) => cell(res.text, k)), ['0', '0', '0', '5', 'R$ 0,00', '0']);
});

test('painel continua na página de gestão re-renderizada com erro de edição', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5 });
  await createTicket({ eventId: id, status: 'confirmed', priceCents: 10000 });
  const res = await (await as('org.a@catraca.dev'))
    .post(`/organizador/eventos/${id}/editar`).type('form').send({ name: '' });
  assert.equal(res.status, 422);
  assert.equal(cell(res.text, 'confirmados'), '1');
  assert.equal(cell(res.text, 'receita'), 'R$ 100,00');
});

test('página de gestão de evento de outro organizador não exibe painel', async () => {
  const id = await createEvent({ organizerId: orgA, status: 'published', capacity: 5, name: 'Painel Vazio' });
  const res = await (await as('org.b@catraca.dev')).get(`/organizador/eventos/${id}`);
  assert.equal(res.status, 404);
  for (const label of LABELS) assert.ok(!res.text.includes(label), `corpo contém ${label}`);
  assert.ok(!res.text.includes('data-painel'));
  assert.ok(!res.text.includes('Painel Vazio'));
});
