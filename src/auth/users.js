import { query } from '../db.js';
import { newId } from '../ids.js';
import { hashPassword } from './password.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

// Também usada por F03 para validar buyerEmail.
export function isValidEmail(email) {
  return EMAIL_RE.test(normalizeEmail(email));
}

// Retorna um mapa { campo: mensagem }; vazio quando o cadastro é válido.
export function validateRegistration({ nome, email, senha }) {
  const errors = {};
  if (!String(nome ?? '').trim()) errors.nome = 'Informe o nome';
  const normalized = normalizeEmail(email);
  if (!normalized) errors.email = 'Informe o e-mail';
  else if (!EMAIL_RE.test(normalized)) errors.email = 'E-mail inválido';
  if (!String(senha ?? '')) errors.senha = 'Informe a senha';
  return errors;
}

// Cria conta de participante. Lança erro com code 'email_taken' quando o e-mail já existe.
export async function createParticipant({ nome, email, senha }) {
  const user = {
    id: newId('usr_'),
    name: String(nome).trim(),
    email: normalizeEmail(email),
    role: 'participant',
  };
  const hash = await hashPassword(senha);
  try {
    await query(
      'INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)',
      [user.id, user.name, user.email, hash, user.role],
    );
  } catch (err) {
    if (err.code === '23505') {
      const taken = new Error('email_taken');
      taken.code = 'email_taken';
      throw taken;
    }
    throw err;
  }
  return user;
}

export async function findByEmail(email) {
  const { rows } = await query(
    'SELECT id, name, email, password_hash, role FROM users WHERE email = $1',
    [normalizeEmail(email)],
  );
  return rows[0] || null;
}
