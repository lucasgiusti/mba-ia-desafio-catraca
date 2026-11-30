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

// Cria um evento por SQL. startsAt default: 30 dias à frente. Devolve o id.
export async function createEvent({
  organizerId,
  name = 'Evento Teste',
  venue = 'Local Teste',
  startsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000),
  capacity = 2,
  priceCents = 10000,
  status = 'draft',
} = {}) {
  const id = newId('evt_');
  await query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, organizerId, name, venue, startsAt, capacity, priceCents, status],
  );
  return id;
}

// Cria um ingresso por SQL direto na tabela tickets (sem passar por compra). Devolve o id.
export async function createTicket({
  eventId,
  status = 'confirmed',
  priceCents = 10000,
  buyerEmail = 'comprador@example.com',
  userId = null,
  channel = 'partner',
  checkedIn = false,
  code = newId('').slice(0, 8).toUpperCase(),
} = {}) {
  const id = newId('tkt_');
  await query(
    `INSERT INTO tickets (id, event_id, code, status, price_cents, buyer_email, user_id, channel, checked_in)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, eventId, code, status, priceCents, buyerEmail, userId, channel, checkedIn],
  );
  return id;
}

export async function userIdByEmail(email) {
  const { rows } = await query('SELECT id FROM users WHERE email = $1', [email]);
  return rows[0]?.id;
}
