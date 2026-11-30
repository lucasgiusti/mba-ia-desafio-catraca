import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../src/seed.js';
import { setupDb, resetDb, agent, loginAs, closeDb } from './helpers.js';

before(setupDb);
beforeEach(async () => {
  await resetDb();
  await seed();
});
after(closeDb);

test('organizador sem sessão redireciona', async () => {
  for (const path of ['/organizador', '/organizador/x', '/organizador/eventos/novo']) {
    const res = await agent().get(path);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.location, '/entrar');
  }
});

test('participante recebe 403 na área', async () => {
  const ag = agent();
  await loginAs(ag, 'participante@catraca.dev', 'catraca123');
  for (const path of ['/organizador', '/organizador/x']) {
    const res = await ag.get(path);
    assert.equal(res.status, 403, path);
    assert.match(res.text, /Acesso restrito a organizadores/);
    assert.doesNotMatch(res.text, /Área do organizador/);
    assert.doesNotMatch(res.text, /Novo evento/);
  }
});

test('organizador acessa a área', async () => {
  const ag = agent();
  await loginAs(ag, 'org.a@catraca.dev', 'catraca123');
  const res = await ag.get('/organizador');
  assert.equal(res.status, 200);
  assert.match(res.text, /Área do organizador/);
});

test('meus ingressos exige participante', async () => {
  const anon = await agent().get('/meus-ingressos');
  assert.equal(anon.status, 302);
  assert.equal(anon.headers.location, '/entrar');

  const o = agent();
  await loginAs(o, 'org.b@catraca.dev', 'catraca123');
  const oRes = await o.get('/meus-ingressos');
  assert.equal(oRes.status, 403);
  assert.match(oRes.text, /Acesso restrito a participantes/);

  const p = agent();
  await loginAs(p, 'participante@catraca.dev', 'catraca123');
  const pRes = await p.get('/meus-ingressos');
  assert.equal(pRes.status, 200);
  assert.match(pRes.text, /Meus ingressos/);
});
