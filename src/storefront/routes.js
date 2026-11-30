// Compra na vitrine e "Meus ingressos" (F04). A regra de compra é toda de purchaseTicket (F03).
import { Router } from 'express';
import { pool } from '../db.js';
import { requireParticipant } from '../auth/middleware.js';
import { purchaseTicket } from '../sales/purchase.js';
import { PurchaseError } from '../sales/errors.js';
import { renderShowcase } from '../events/showcase.js';
import { listTicketsByUser } from './my-tickets.js';

export const storefrontRouter = Router();

const ERRORS = {
  invalid_card: { status: 422, message: 'O número do cartão deve ter 16 dígitos' },
  event_not_available: { status: 404, message: 'Evento indisponível' },
  sold_out: { status: 409, message: 'Ingressos esgotados' },
};

storefrontRouter.post('/eventos/:id/comprar', requireParticipant, async (req, res, next) => {
  try {
    const user = res.locals.currentUser;
    const { rows } = await pool.query('SELECT email FROM users WHERE id = $1', [user.id]);
    await purchaseTicket({
      eventId: req.params.id,
      buyerEmail: rows[0]?.email,
      cardNumber: req.body.cardNumber,
      userId: user.id,
      channel: 'storefront',
    });
    res.redirect(302, '/meus-ingressos');
  } catch (err) {
    if (!(err instanceof PurchaseError)) return next(err);
    const { status, message } = ERRORS[err.code];
    try {
      await renderShowcase(res, { status, errorMessage: message });
    } catch (renderErr) {
      next(renderErr);
    }
  }
});

storefrontRouter.get('/meus-ingressos', requireParticipant, async (req, res, next) => {
  try {
    const tickets = await listTicketsByUser(pool, res.locals.currentUser.id);
    res.render('storefront/my-tickets', { title: 'Meus ingressos', tickets });
  } catch (err) {
    next(err);
  }
});
