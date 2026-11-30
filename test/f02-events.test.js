import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { getSeats } from '../src/events/seats.js';
import { setupDb, resetDb, closeDb, agent, loginAs, createEvent, createTicket, userIdByEmail } from './helpers.js';

const PASS = 'catraca123';
const DAY = 24 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
// "AAAA-MM-DDT21:00" em America/Sao_Paulo, deslocado em `days` dias a partir de hoje.
function localDate(days) {
  const d = new Date(Date.now() - 3 * 3600 * 1000 + days * DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T21:00`;
}
const FUTURO = localDate(30);
const ONTEM = localDate(-1);

let orgA;
let orgB;
before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
  orgA = await userIdByEmail('org.a@catraca.dev');
  orgB = await userIdByEmail('org.b@catraca.dev');
});
after(closeDb);

async function as(email) {
  const ag = agent();
  await loginAs(ag, email, PASS);
  return ag;
}
const asA = () => as('org.a@catraca.dev');
const asB = () => as('org.b@catraca.dev');

const form = (patch = {}) => ({ name: 'Jazz no Porão', venue: 'Porão', startsAt: FUTURO, capacity: '2', price: '100,00', ...patch });
const INVALID = [{ capacity: '0' }, { capacity: '1.5' }, { price: '0' }, { price: '-10' }, { name: '' }, { venue: '' }];

async function row(id) {
  const { rows } = await query('SELECT * FROM events WHERE id = $1', [id]);
  return rows[0];
}

test('F02 criar: evento válido nasce rascunho', async () => {
  const a = await asA();
  const res = await a.post('/organizador/eventos/novo').type('form').send(form());
  assert.equal(res.status, 302);
  assert.match(res.headers.location, /^\/organizador\/eventos\/evt_[a-z0-9]+$/);
  const id = res.headers.location.split('/').pop();
  const ev = await row(id);
  assert.equal(ev.status, 'draft');
  assert.equal(ev.price_cents, 10000);
  assert.equal(ev.capacity, 2);
  assert.equal(ev.organizer_id, orgA);

  const list = await a.get('/organizador');
  assert.equal(list.status, 200);
  assert.match(list.text, /Jazz no Porão/);
  assert.match(list.text, /Rascunho/);
  assert.ok(list.text.includes(`href="/organizador/eventos/${id}"`));
});

test('F02 criar: data passada rejeitada', async () => {
  const a = await asA();
  const res = await a.post('/organizador/eventos/novo').type('form').send(form({ startsAt: ONTEM }));
  assert.equal(res.status, 422);
  assert.match(res.text, /A data de início precisa estar no futuro/);
  assert.match(res.text, /value="Jazz no Porão"/);
  const { rows } = await query('SELECT count(*)::int AS n FROM events');
  assert.equal(rows[0].n, 0);
});

test('F02 criar: campos inválidos rejeitados', async () => {
  const a = await asA();
  for (const patch of INVALID) {
    const res = await a.post('/organizador/eventos/novo').type('form').send(form(patch));
    assert.equal(res.status, 422, JSON.stringify(patch));
  }
  const { rows } = await query('SELECT count(*)::int AS n FROM events');
  assert.equal(rows[0].n, 0);
});

test('F02 editar: data passada rejeitada', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Evento Secreto A', venue: 'Bar do Zé' });
  const before = (await row(id)).starts_at.getTime();
  const a = await asA();
  const res = await a
    .post(`/organizador/eventos/${id}/editar`)
    .type('form')
    .send(form({ name: 'Evento Secreto A', venue: 'Bar do Zé', startsAt: ONTEM }));
  assert.equal(res.status, 422);
  assert.match(res.text, /A data de início precisa estar no futuro/);
  assert.equal((await row(id)).starts_at.getTime(), before);
});

test('F02 editar: campos inválidos rejeitados', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Evento Secreto A', venue: 'Bar do Zé' });
  const a = await asA();
  for (const patch of INVALID) {
    const res = await a
      .post(`/organizador/eventos/${id}/editar`)
      .type('form')
      .send(form({ name: 'Evento Secreto A', venue: 'Bar do Zé', ...patch }));
    assert.equal(res.status, 422, JSON.stringify(patch));
  }
  const ev = await row(id);
  assert.deepEqual([ev.name, ev.venue, ev.capacity, ev.price_cents], ['Evento Secreto A', 'Bar do Zé', 2, 10000]);
});

test('F02 lotação: 2 ocupadas rejeita lotação 1 e aceita 2 e 3', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Evento Ocupado A', venue: 'Galpão', capacity: 5, status: 'published' });
  for (const status of ['pending', 'confirmed', 'declined', 'refunded']) await createTicket({ eventId: id, status });
  const a = await asA();
  const edit = (capacity) =>
    a.post(`/organizador/eventos/${id}/editar`).type('form').send(form({ name: 'Evento Ocupado A', venue: 'Galpão', capacity }));

  const r1 = await edit('1');
  assert.equal(r1.status, 422);
  assert.match(r1.text, /A lotação não pode ser menor que as vagas ocupadas \(2\)/);
  assert.equal((await row(id)).capacity, 5);

  const r2 = await edit('2');
  assert.equal(r2.status, 302);
  assert.equal(r2.headers.location, `/organizador/eventos/${id}`);
  assert.equal((await row(id)).capacity, 2);

  const r3 = await edit('3');
  assert.equal(r3.status, 302);
  assert.equal((await row(id)).capacity, 3);
});

test('F02 lotação: edição e compra concorrentes não deixam lotação abaixo das ocupadas', async () => {
  const id = await createEvent({ organizerId: orgA, capacity: 2, status: 'published' });
  await createTicket({ eventId: id, status: 'confirmed' });
  const a = await asA();

  // "Compra" simulada: trava o evento, e só insere o ingresso depois que a edição já está esperando o lock.
  const client = await pool.connect();
  let editRes;
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [id]);
    const editing = a
      .post(`/organizador/eventos/${id}/editar`)
      .type('form')
      .send(form({ capacity: '1' }))
      .then((r) => r);
    await new Promise((r) => setTimeout(r, 200));
    await client.query(
      `INSERT INTO tickets (id, event_id, code, status, price_cents, buyer_email, channel)
       VALUES ('tkt_concorrente', $1, 'CONC0001', 'pending', 10000, 'x@example.com', 'partner')`,
      [id],
    );
    await client.query('COMMIT');
    editRes = await editing;
  } finally {
    client.release();
  }
  assert.equal(editRes.status, 422);
  const seats = await getSeats(pool, id);
  assert.ok(seats.capacity >= seats.occupied, JSON.stringify(seats));
  assert.deepEqual(seats, { capacity: 2, occupied: 2, available: 0 });
});

test('F02 preço: edição de 100,00 para 150,00 aparece na gestão', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Show Publicado A', venue: 'Teatro Central', status: 'published' });
  const a = await asA();
  const res = await a
    .post(`/organizador/eventos/${id}/editar`)
    .type('form')
    .send(form({ name: 'Show Publicado A', venue: 'Teatro Central', price: '150,00' }));
  assert.equal(res.status, 302);
  const page = await a.get(`/organizador/eventos/${id}`);
  assert.match(page.text, /R\$ 150,00/);
  // curl -L -X POST repete o POST no destino do redirect: a gestão responde 200 sem efeito.
  const replay = await a.post(`/organizador/eventos/${id}`);
  assert.equal(replay.status, 200);
  assert.match(replay.text, /R\$ 150,00/);
  assert.doesNotMatch(page.text, /R\$ 100,00/);
  const ev = await row(id);
  assert.equal(ev.price_cents, 15000);
  assert.equal(ev.status, 'published');
});

test('F02 publicar: rascunho vira publicado; publicar de novo não muda nada', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Evento Secreto A' });
  const a = await asA();
  const page = await a.get(`/organizador/eventos/${id}`);
  assert.ok(page.text.includes(`action="/organizador/eventos/${id}/publicar"`));
  assert.match(page.text, />Publicar</);

  const res = await a.post(`/organizador/eventos/${id}/publicar`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, `/organizador/eventos/${id}`);
  assert.equal((await row(id)).status, 'published');

  const again = await a.post(`/organizador/eventos/${id}/publicar`);
  assert.equal(again.status, 302);
  assert.equal((await row(id)).status, 'published');

  const after = await a.get(`/organizador/eventos/${id}`);
  assert.match(after.text, /Publicado/);
  assert.doesNotMatch(after.text, /Publicar/);
});

test('F02 gestão: endereço próprio por evento', async () => {
  const e1 = await createEvent({ organizerId: orgA, name: 'Evento Um' });
  const e2 = await createEvent({ organizerId: orgA, name: 'Evento Dois', status: 'published' });
  const a = await asA();
  const p1 = await a.get(`/organizador/eventos/${e1}`);
  const p2 = await a.get(`/organizador/eventos/${e2}`);
  assert.equal(p1.status, 200);
  assert.equal(p2.status, 200);
  assert.match(p1.text, /Evento Um/);
  assert.doesNotMatch(p1.text, /Evento Dois/);
  assert.match(p2.text, /Evento Dois/);
  assert.doesNotMatch(p2.text, /Evento Um/);
  assert.ok(p1.text.includes(`action="/organizador/eventos/${e1}/editar"`));
  assert.match(p1.text, /name="capacity"/);
});

test('F02 isolamento: B não vê nem opera eventos de A', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Evento Secreto A', venue: 'Bar do Zé' });
  await createEvent({ organizerId: orgB, name: 'Evento do B' });
  const b = await asB();

  const list = await b.get('/organizador');
  assert.doesNotMatch(list.text, /Evento Secreto A/);
  assert.match(list.text, /Evento do B/);

  const page = await b.get(`/organizador/eventos/${id}`);
  assert.equal(page.status, 404);
  for (const s of ['Evento Secreto A', 'Bar do Zé', 'R$ 100,00']) assert.ok(!page.text.includes(s), s);
  assert.match(page.text, /Página não encontrada/);

  const edit = await b
    .post(`/organizador/eventos/${id}/editar`)
    .type('form')
    .send(form({ name: 'Invadido por B', venue: 'Outro', capacity: '9', price: '1,00' }));
  assert.equal(edit.status, 404);
  assert.doesNotMatch(edit.text, /Evento Secreto A/);

  const pub = await b.post(`/organizador/eventos/${id}/publicar`);
  assert.equal(pub.status, 404);

  const ev = await row(id);
  assert.deepEqual(
    [ev.name, ev.venue, ev.capacity, ev.price_cents, ev.status],
    ['Evento Secreto A', 'Bar do Zé', 2, 10000, 'draft'],
  );

  const a = await asA();
  const missing = await a.get('/organizador/eventos/evt_naoexiste');
  assert.equal(missing.status, 404);
  const main = (html) => html.slice(html.indexOf('<main>'));
  assert.equal(main(missing.text), main(page.text));
});

test('F02 isolamento: participante 403 e visitante redirecionado', async () => {
  const id = await createEvent({ organizerId: orgA, name: 'Evento Secreto A', venue: 'Bar do Zé' });
  const p = await as('participante@catraca.dev');
  const res = await p.get(`/organizador/eventos/${id}`);
  assert.equal(res.status, 403);
  assert.doesNotMatch(res.text, /Evento Secreto A|Bar do Zé/);

  const anon = await agent().get(`/organizador/eventos/${id}`);
  assert.equal(anon.status, 302);
  assert.equal(anon.headers.location, '/entrar');
  assert.doesNotMatch(anon.text, /Evento Secreto A|Bar do Zé/);
});

test('F02 publicar: rascunho fica fora da vitrine e publicado aparece', async () => {
  const id = await createEvent({
    organizerId: orgA,
    name: 'Evento Secreto A',
    venue: 'Bar do Zé',
    startsAt: new Date('2027-01-16T00:00:00Z'),
  });
  await createEvent({ organizerId: orgA, name: 'Evento Cancelado', status: 'cancelled' });
  const before = await agent().get('/');
  assert.equal(before.status, 200);
  assert.doesNotMatch(before.text, /Evento Secreto A/);
  assert.doesNotMatch(before.text, /Evento Cancelado/);
  assert.match(before.text, /Nenhum evento à venda/);

  const a = await asA();
  await a.post(`/organizador/eventos/${id}/publicar`);

  const after = await agent().get('/');
  assert.equal(after.status, 200);
  assert.ok(after.text.includes(`data-event-id="${id}"`));
  assert.match(after.text, /Evento Secreto A/);
  assert.match(after.text, /15\/01\/2027 21:00/);
  assert.match(after.text, /Bar do Zé/);
  assert.match(after.text, /R\$ 100,00/);
  assert.doesNotMatch(after.text, /Evento Cancelado/);
});
