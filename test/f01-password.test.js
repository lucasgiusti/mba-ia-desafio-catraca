import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { isValidEmail, normalizeEmail, validateRegistration } from '../src/auth/users.js';

test('hash e verificação', async () => {
  const h1 = await hashPassword('segredo1');
  const h2 = await hashPassword('segredo1');
  assert.match(h1, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(h1, h2);
  assert.equal(await verifyPassword('segredo1', h1), true);
  assert.equal(await verifyPassword('errada', h1), false);
  assert.equal(await verifyPassword('segredo1', 'lixo'), false);
});

test('isValidEmail', () => {
  for (const ok of ['ana@example.com', ' Ana@Example.COM ', 'a.b+c@sub.dominio.dev']) {
    assert.equal(isValidEmail(ok), true, ok);
  }
  for (const bad of ['', 'ana@', 'ana.example.com', 'ana@example', 'a b@example.com', '@example.com']) {
    assert.equal(isValidEmail(bad), false, bad);
  }
  assert.equal(normalizeEmail('  Ana@Example.COM '), 'ana@example.com');
});

test('validateRegistration', () => {
  assert.deepEqual(validateRegistration({ nome: 'Ana', email: 'ana@example.com', senha: 'x' }), {});
  assert.deepEqual(validateRegistration({ nome: ' ', email: '', senha: '' }), {
    nome: 'Informe o nome',
    email: 'Informe o e-mail',
    senha: 'Informe a senha',
  });
  assert.equal(validateRegistration({ nome: 'Ana', email: 'ana@', senha: 'x' }).email, 'E-mail inválido');
});
