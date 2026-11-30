// Check-in (F06), montado em /organizador depois de requireOrganizer e antes das rotas de F02.
// PRG: o POST grava o resultado na sessão e responde 303 para a página de gestão, que o exibe uma vez.
import { Router } from 'express';
import { withTransaction } from '../db.js';
import { loadOwnedEvent } from '../events/ownership.js';
import { checkInTicket } from './checkin.js';
import { CHECKIN_MESSAGES } from './messages.js';

export const checkinRouter = Router();

// Antes da página de gestão (F02): move o resultado do último check-in deste evento da sessão
// para res.locals.checkinMessage e o remove da sessão (recarregar não repete a mensagem).
checkinRouter.all('/eventos/:id', (req, res, next) => {
  const flash = req.session?.checkinResult;
  if (flash && flash.eventId === req.params.id) {
    res.locals.checkinMessage = CHECKIN_MESSAGES[flash.result];
    req.session.checkinResult = null;
  }
  next();
});

checkinRouter.post('/eventos/:id/checkin', loadOwnedEvent, async (req, res, next) => {
  try {
    const eventId = res.locals.event.id;
    const result = await withTransaction((client) => checkInTicket(client, eventId, req.body?.code));
    req.session.checkinResult = { eventId, result };
    res.redirect(303, `/organizador/eventos/${eventId}`);
  } catch (err) {
    next(err);
  }
});
