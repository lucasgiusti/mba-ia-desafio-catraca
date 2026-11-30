// Vitrine pública (R02): eventos publicados e não cancelados, sem login.
// F04: cada evento leva a oferta de compra (decideOffer) e a página aceita uma mensagem de erro.
import { Router } from 'express';
import { pool } from '../db.js';
import { listOnSaleEvents } from './repository.js';
import { formatCents, formatDateTime } from './format.js';
import { decideOffer } from '../storefront/offer.js';

export const showcaseRouter = Router();

// Renderiza a vitrine; usada pelo GET / e pela re-renderização após erro na compra (F04).
export async function renderShowcase(res, { status = 200, errorMessage = null } = {}) {
  const user = res.locals.currentUser;
  const events = (await listOnSaleEvents(pool)).map((e) => ({ ...e, offer: decideOffer(e.available, user) }));
  res.status(status).render('vitrine', { title: 'Eventos', events, errorMessage, formatCents, formatDateTime });
}

showcaseRouter.get('/', async (req, res, next) => {
  try {
    await renderShowcase(res);
  } catch (err) {
    next(err);
  }
});
