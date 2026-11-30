import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { query } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { seed, SEED_USERS } from '../src/seed.js';
import { setupDb, resetDb, agent, closeDb } from './helpers.js';

before(setupDb);
beforeEach(resetDb);
after(closeDb);

test('migrate é idempotente', async () => {
  await migrate();
  await migrate();
  const files = (await readdir(new URL('../src/migrations/', import.meta.url))).filter((f) =>
    f.endsWith('.sql'),
  );
  const { rows } = await query('SELECT version, count(*)::int AS n FROM schema_migrations GROUP BY version');
  assert.equal(rows.length, files.length);
  for (const r of rows) assert.equal(r.n, 1);
  assert.ok(rows.some((r) => r.version === '001_users.sql'));
});

test('seed cria as três contas', async () => {
  await seed();
  const { rows } = await query('SELECT email, role, name FROM users ORDER BY email');
  assert.deepEqual(
    rows.map((r) => [r.email, r.role, r.name]),
    [
      ['org.a@catraca.dev', 'organizer', 'Organizadora A'],
      ['org.b@catraca.dev', 'organizer', 'Organizador B'],
      ['participante@catraca.dev', 'participant', 'Participante Seed'],
    ],
  );
});

test('seed roda duas vezes sem duplicar', async () => {
  await seed();
  await seed();
  const { rows } = await query('SELECT email, count(*)::int AS n FROM users GROUP BY email');
  assert.equal(rows.length, SEED_USERS.length);
  for (const r of rows) assert.equal(r.n, 1);
});

test('seed não altera conta existente', async () => {
  await seed();
  await query("UPDATE users SET password_hash = 'scrypt$00$00' WHERE email = 'org.a@catraca.dev'");
  await seed();
  const { rows } = await query("SELECT password_hash FROM users WHERE email = 'org.a@catraca.dev'");
  assert.equal(rows[0].password_hash, 'scrypt$00$00');
});

test('health responde ok', async () => {
  const res = await agent().get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});
