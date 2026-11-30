import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieSession from 'cookie-session';
import { config } from './config.js';
import { query } from './db.js';
import { authRouter } from './auth/routes.js';
import { loadCurrentUser, requireOrganizer, requireParticipant } from './auth/middleware.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createApp() {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));

  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use(
    cookieSession({
      name: 'session',
      keys: [config.sessionSecret],
      httpOnly: true,
      sameSite: 'lax',
    }),
  );
  app.use(loadCurrentUser);

  app.get('/health', async (req, res) => {
    try {
      await query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use(authRouter);

  // Ponto de montagem: API de parceiros (F03) em /api/partner.

  // Área de organizador: proteção por prefixo antes de qualquer rota da área (R13).
  app.use('/organizador', requireOrganizer);
  // Ponto de montagem: rotas de organizador de F02/F05/F06/F07 (substituem a página provisória).
  app.get('/organizador', (req, res) => {
    res.render('organizer/index', { title: 'Área do organizador' });
  });

  // Ponto de montagem: vitrine e compra (F02/F04) substituem a página provisória.
  app.get('/', (req, res) => {
    res.render('home', { title: 'Eventos' });
  });

  // Ponto de montagem: "Meus ingressos" real (F04) substitui a página provisória.
  app.get('/meus-ingressos', requireParticipant, (req, res) => {
    res.render('participant/tickets', { title: 'Meus ingressos' });
  });

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found' });
    res.status(404).render('errors/404', { title: 'Página não encontrada' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'internal_error' });
    res.status(500).render('errors/500', { title: 'Erro interno' });
  });

  return app;
}
