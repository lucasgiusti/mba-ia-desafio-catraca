import { fileURLToPath } from 'node:url';
import { query, closePool } from './db.js';
import { newId } from './ids.js';
import { hashPassword } from './auth/password.js';

export const SEED_PASSWORD = 'catraca123';

export const SEED_USERS = [
  { name: 'Organizadora A', email: 'org.a@catraca.dev', role: 'organizer' },
  { name: 'Organizador B', email: 'org.b@catraca.dev', role: 'organizer' },
  { name: 'Participante Seed', email: 'participante@catraca.dev', role: 'participant' },
];

// Idempotente: cria as contas ausentes e nunca altera as existentes.
export async function seed() {
  for (const u of SEED_USERS) {
    const hash = await hashPassword(SEED_PASSWORD);
    await query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [newId('usr_'), u.name, u.email, hash, u.role],
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await seed();
    await closePool();
    console.log('seed concluída');
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
