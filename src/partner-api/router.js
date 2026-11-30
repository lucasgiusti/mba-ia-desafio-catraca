// API de parceiros (contrato fixo do brief). Ordem: chave (401) -> corpo (422) -> evento (404) -> vaga (409).
import express from 'express';
import { pool } from '../db.js';
import { listOnSaleEvents } from '../events/repository.js';
import { purchaseTicket, CARD_RE } from '../sales/purchase.js';
import { PurchaseError } from '../sales/errors.js';
import { findTicketById } from '../sales/tickets.js';
import { requirePartnerKey } from './auth.js';
import { toPartnerEvent, toPartnerTicket } from './serializers.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PURCHASE_ERRORS = {
  invalid_card: [422, 'invalid_request'],
  event_not_available: [404, 'event_not_available'],
  sold_out: [409, 'sold_out'],
};

function validPurchaseBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const { buyerEmail, cardNumber } = body;
  return typeof buyerEmail === 'string' && EMAIL_RE.test(buyerEmail)
    && typeof cardNumber === 'string' && CARD_RE.test(cardNumber);
}

export const partnerRouter = express.Router();

// A chave vem antes do parser de JSON: requisição sem chave nunca chega a ter o corpo avaliado.
partnerRouter.use(requirePartnerKey);
partnerRouter.use(express.json());

partnerRouter.get('/events', async (req, res, next) => {
  try {
    const events = await listOnSaleEvents(pool);
    res.json(events.map(toPartnerEvent));
  } catch (err) {
    next(err);
  }
});

partnerRouter.post('/events/:eventId/purchases', async (req, res, next) => {
  if (!validPurchaseBody(req.body)) return res.status(422).json({ error: 'invalid_request' });
  try {
    const result = await purchaseTicket({
      eventId: req.params.eventId,
      buyerEmail: req.body.buyerEmail,
      cardNumber: req.body.cardNumber,
      userId: null,
      channel: 'partner',
    });
    res.status(202).json(result);
  } catch (err) {
    if (err instanceof PurchaseError) {
      const [status, error] = PURCHASE_ERRORS[err.code];
      return res.status(status).json({ error });
    }
    next(err);
  }
});

partnerRouter.get('/tickets/:ticketId', async (req, res, next) => {
  try {
    const ticket = await findTicketById(pool, req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'ticket_not_found' });
    res.json(toPartnerTicket(ticket));
  } catch (err) {
    next(err);
  }
});

// JSON mal formado (ou corpo ilegível) conta como corpo inválido.
// eslint-disable-next-line no-unused-vars
partnerRouter.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || (err.status >= 400 && err.status < 500)) {
    return res.status(422).json({ error: 'invalid_request' });
  }
  console.error(err);
  res.status(500).json({ error: 'internal_error' });
});
