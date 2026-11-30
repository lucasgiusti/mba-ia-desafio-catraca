import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieSession from 'cookie-session';
import { config } from './config.js';
import { query } from './db.js';
import { authRouter } from './auth/routes.js';
import { loadCurrentUser, requireOrganizer } from './auth/middleware.js';
import { organizerRouter } from './events/routes.js';
import { showcaseRouter } from './events/showcase.js';
import { partnerRouter } from './partner-api/router.js';
import { cancellationRouter } from './cancellation/routes.js';
import { storefrontRouter } from './storefront/routes.js';
import { checkinRouter } from './checkin/routes.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createApp() {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));

  // API de parceiros (F03): montada antes dos parsers globais para a chave (401) ser verificada
  // antes do corpo (422); tem o próprio express.json() depois da chave.
  app.use('/api/partner', partnerRouter);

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

  // Área de organizador: proteção por prefixo antes de qualquer rota da área (R13).
  app.use('/organizador', requireOrganizer);
  // Check-in (F06): antes de F02, para entregar à página de gestão o resultado do último check-in.
  app.use('/organizador', checkinRouter);
  // Rotas de organizador de F02 (lista, criação, gestão, edição e publicação); F05/F06/F07 montam aqui as suas.
  app.use('/organizador', organizerRouter);
  // Cancelamento (F05).
  app.use('/organizador', cancellationRouter);

  // Vitrine (F02); F04 encaixa a compra no cartão do evento.
  app.use(showcaseRouter);

  // Compra na vitrine e "Meus ingressos" (F04).
  app.use(storefrontRouter);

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
