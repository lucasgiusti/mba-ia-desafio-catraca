// Vitrine pública (R02): eventos publicados e não cancelados, sem login.
import { Router } from 'express';
import { pool } from '../db.js';
import { listOnSaleEvents } from './repository.js';
import { formatCents, formatDateTime } from './format.js';

export const showcaseRouter = Router();

showcaseRouter.get('/', async (req, res, next) => {
  try {
    const events = await listOnSaleEvents(pool);
    res.render('vitrine', { title: 'Eventos', events, formatCents, formatDateTime });
  } catch (err) {
    next(err);
  }
});
