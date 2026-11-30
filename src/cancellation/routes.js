// Rota de cancelamento (montada em /organizador, depois de requireOrganizer).
import { Router } from 'express';
import { loadOwnedEvent, renderNotFound } from '../events/ownership.js';
import { renderManage } from '../events/routes.js';
import { cancelEvent, CancelError, CANCELLED_MESSAGE, NOT_PUBLISHED_MESSAGE } from './cancel-event.js';

export const cancellationRouter = Router();

const MESSAGES = { EVENT_CANCELLED: CANCELLED_MESSAGE, EVENT_NOT_PUBLISHED: NOT_PUBLISHED_MESSAGE };

cancellationRouter.post('/eventos/:id/cancelar', loadOwnedEvent, async (req, res, next) => {
  try {
    await cancelEvent(res.locals.event.id);
    res.redirect(303, `/organizador/eventos/${res.locals.event.id}`);
  } catch (err) {
    if (!(err instanceof CancelError)) return next(err);
    if (err.code === 'EVENT_NOT_FOUND') return renderNotFound(res);
    renderManage(res, 409, { error: MESSAGES[err.code] });
  }
});
