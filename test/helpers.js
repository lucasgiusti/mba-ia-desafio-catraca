// Helpers compartilhados pelos testes de todas as features.
import request from 'supertest';
import { pool, query } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { newId } from '../src/ids.js';
import { hashPassword } from '../src/auth/password.js';
import { createApp } from '../src/app.js';

let migrated = false;

// Aplica as migrações uma vez por processo de teste.
export async function setupDb() {
  if (!migrated) {
    await migrate();
    migrated = true;
  }
}

// Esvazia todas as tabelas de public, exceto schema_migrations.
export async function resetDb() {
  const { rows } = await query(
    `SELECT tablename FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
  );
  if (rows.length === 0) return;
  const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
  await query(`TRUNCATE ${tables} CASCADE`);
}

// Cria uma conta por SQL. Devolve { id, name, email, role, password }.
export async function createUser({
  role = 'participant',
  name = role === 'organizer' ? 'Organizador Teste' : 'Participante Teste',
  email = `${newId('u')}@example.com`,
  password = 'segredo1',
} = {}) {
  const id = newId('usr_');
  await query(
    'INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)',
    [id, name, email.toLowerCase(), await hashPassword(password), role],
  );
  return { id, name, email: email.toLowerCase(), role, password };
}

// Agente supertest sobre createApp() que mantém cookies entre requisições.
export function agent() {
  return request.agent(createApp());
}

export async function loginAs(ag, email, senha) {
  const res = await ag.post('/entrar').type('form').send({ email, senha });
  if (res.status !== 302) throw new Error(`login falhou para ${email}: ${res.status}`);
  return res;
}

export async function closeDb() {
  await pool.end();
}
