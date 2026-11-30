import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../src/db.js';
import { seed } from '../src/seed.js';
import { setupDb, resetDb, agent, loginAs, closeDb } from './helpers.js';

before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
});
after(closeDb);

async function countUsers() {
  const { rows } = await query('SELECT count(*)::int AS n FROM users');
  return rows[0].n;
}

function hasSessionCookie(res) {
  return (res.headers['set-cookie'] || []).some((c) => c.startsWith('session='));
}

test('cadastro válido cria participante e abre sessão', async () => {
  const ag = agent();
  const res = await ag
    .post('/cadastro')
    .type('form')
    .send({ nome: '  Ana Teste ', email: ' Ana@Example.com ', senha: 'segredo1' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/');
  assert.ok(hasSessionCookie(res));
  const { rows } = await query("SELECT name, role, password_hash FROM users WHERE email = 'ana@example.com'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Ana Teste');
  assert.equal(rows[0].role, 'participant');
  assert.match(rows[0].password_hash, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  const home = await ag.get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /Ana Teste/);
  assert.match(home.text, /Sair/);
});

test('cadastro ignora campo role', async () => {
  const res = await agent()
    .post('/cadastro')
    .type('form')
    .send({ nome: 'Tentativa', email: 'papel@example.com', senha: 'segredo1', role: 'organizer' });
  assert.equal(res.status, 302);
  const { rows } = await query("SELECT role FROM users WHERE email = 'papel@example.com'");
  assert.equal(rows[0].role, 'participant');
});

test('cadastro com e-mail duplicado', async () => {
  const before = await countUsers();
  for (const email of ['participante@catraca.dev', 'PARTICIPANTE@Catraca.dev']) {
    const res = await agent().post('/cadastro').type('form').send({ nome: 'Outro', email, senha: 'x' });
    assert.equal(res.status, 422);
    assert.match(res.text, /E-mail já cadastrado/);
    assert.ok(!hasSessionCookie(res));
  }
  assert.equal(await countUsers(), before);
});

test('cadastro com campo vazio', async () => {
  const before = await countUsers();
  const cases = [
    [{ nome: '', email: 'a@example.com', senha: 'x' }, 'Informe o nome'],
    [{ nome: 'Ana', email: '', senha: 'x' }, 'Informe o e-mail'],
    [{ nome: 'Ana', email: 'b@example.com', senha: '' }, 'Informe a senha'],
  ];
  for (const [body, msg] of cases) {
    const res = await agent().post('/cadastro').type('form').send(body);
    assert.equal(res.status, 422);
    assert.ok(res.text.includes(msg), msg);
  }
  assert.equal(await countUsers(), before);
});

test('cadastro com e-mail mal formado', async () => {
  const before = await countUsers();
  for (const email of ['ana@', 'ana.example.com']) {
    const res = await agent().post('/cadastro').type('form').send({ nome: 'Ana', email, senha: 'x' });
    assert.equal(res.status, 422);
    assert.match(res.text, /E-mail inválido/);
  }
  assert.equal(await countUsers(), before);
});

test('cadastro preserva valores', async () => {
  const res = await agent()
    .post('/cadastro')
    .type('form')
    .send({ nome: 'Nome Preservado', email: 'preservado@', senha: 'senhaSecreta123' });
  assert.equal(res.status, 422);
  assert.match(res.text, /value="Nome Preservado"/);
  assert.match(res.text, /value="preservado@"/);
  assert.ok(!res.text.includes('senhaSecreta123'));
});

test('entrada de organizador', async () => {
  const res = await agent().post('/entrar').type('form').send({ email: 'org.a@catraca.dev', senha: 'catraca123' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/organizador');
  assert.ok(hasSessionCookie(res));
});

test('entrada de participante', async () => {
  const res = await agent()
    .post('/entrar')
    .type('form')
    .send({ email: 'participante@catraca.dev', senha: 'catraca123' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/');
});

test('entrada com senha errada', async () => {
  const res = await agent().post('/entrar').type('form').send({ email: 'participante@catraca.dev', senha: 'errada' });
  assert.equal(res.status, 401);
  assert.match(res.text, /E-mail ou senha inválidos/);
  assert.match(res.text, /value="participante@catraca.dev"/);
  assert.ok(!hasSessionCookie(res));
});

test('entrada com e-mail inexistente', async () => {
  const res = await agent().post('/entrar').type('form').send({ email: 'ninguem@example.com', senha: 'catraca123' });
  assert.equal(res.status, 401);
  assert.match(res.text, /E-mail ou senha inválidos/);
});

test('sair encerra a sessão', async () => {
  const ag = agent();
  await loginAs(ag, 'participante@catraca.dev', 'catraca123');
  assert.equal((await ag.get('/meus-ingressos')).status, 200);
  const res = await ag.post('/sair');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/');
  const after = await ag.get('/meus-ingressos');
  assert.equal(after.status, 302);
  assert.equal(after.headers.location, '/entrar');
});

test('cabeçalho por papel', async () => {
  const anon = await agent().get('/');
  assert.match(anon.text, />Entrar</);
  assert.match(anon.text, />Criar conta</);
  assert.doesNotMatch(anon.text, /Sair/);

  const p = agent();
  await loginAs(p, 'participante@catraca.dev', 'catraca123');
  const pHome = await p.get('/');
  assert.match(pHome.text, /Meus ingressos/);
  assert.match(pHome.text, /Participante Seed/);
  assert.doesNotMatch(pHome.text, /Área do organizador/);
  assert.doesNotMatch(pHome.text, />Entrar</);

  const o = agent();
  await loginAs(o, 'org.a@catraca.dev', 'catraca123');
  const oHome = await o.get('/');
  assert.match(oHome.text, /Área do organizador/);
  assert.match(oHome.text, /Organizadora A/);
  assert.doesNotMatch(oHome.text, /Meus ingressos/);
});
