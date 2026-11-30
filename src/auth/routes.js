import { Router } from 'express';
import { createParticipant, findByEmail, normalizeEmail, validateRegistration } from './users.js';
import { verifyPassword } from './password.js';

export const authRouter = Router();

function openSession(req, user) {
  req.session = { userId: user.id, name: user.name, role: user.role };
}

authRouter.get('/cadastro', (req, res) => {
  res.render('auth/cadastro', { title: 'Criar conta', values: {}, errors: {} });
});

authRouter.post('/cadastro', async (req, res, next) => {
  // Só nome, e-mail e senha são lidos; qualquer outro campo (ex.: role) é ignorado.
  const { nome, email, senha } = req.body || {};
  const values = { nome: String(nome ?? '').trim(), email: String(email ?? '').trim() };
  const errors = validateRegistration({ nome, email, senha });
  if (Object.keys(errors).length === 0) {
    try {
      const user = await createParticipant({ nome, email, senha });
      openSession(req, user);
      return res.redirect(302, '/');
    } catch (err) {
      if (err.code !== 'email_taken') return next(err);
      errors.email = 'E-mail já cadastrado';
    }
  }
  res.status(422).render('auth/cadastro', { title: 'Criar conta', values, errors });
});

authRouter.get('/entrar', (req, res) => {
  res.render('auth/entrar', { title: 'Entrar', email: '', error: null });
});

authRouter.post('/entrar', async (req, res, next) => {
  const { email, senha } = req.body || {};
  try {
    const user = email && senha ? await findByEmail(email) : null;
    const ok = user ? await verifyPassword(senha, user.password_hash) : false;
    if (!ok) {
      return res.status(401).render('auth/entrar', {
        title: 'Entrar',
        email: normalizeEmail(email),
        error: 'E-mail ou senha inválidos',
      });
    }
    openSession(req, user);
    res.redirect(302, user.role === 'organizer' ? '/organizador' : '/');
  } catch (err) {
    next(err);
  }
});

authRouter.post('/sair', (req, res) => {
  req.session = null;
  res.redirect(302, '/');
});
