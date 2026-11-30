// Rotas da área de organizador (montadas em /organizador, depois de requireOrganizer).
import { Router } from 'express';
import { pool, withTransaction } from '../db.js';
import * as repo from './repository.js';
import { getSeats } from './seats.js';
import { loadOwnedEvent, renderNotFound } from './ownership.js';
import { validateEvent, capacityBelowOccupiedMessage } from './validation.js';
import { attachDashboard } from '../dashboard/middleware.js';
import { formatCents, formatDateTime, statusLabel, toDateTimeLocal, toPriceInput } from './format.js';

// Irreversibilidade (R11, F05): evento cancelado não é editado nem republicado.
const CANCELLED_MESSAGE = 'Evento cancelado não pode ser alterado';

function renderCancelled(res) {
  res.locals.event.status = 'cancelled';
  return renderManage(res, 409, { error: CANCELLED_MESSAGE });
}

export const organizerRouter = Router();

const helpers = { formatCents, formatDateTime, statusLabel };

function formValues(event) {
  return {
    name: event.name,
    venue: event.venue,
    startsAt: toDateTimeLocal(event.startsAt),
    capacity: String(event.capacity),
    price: toPriceInput(event.priceCents),
  };
}

export function renderManage(res, status, { values, errors = {}, error = null } = {}) {
  const event = res.locals.event;
  res.status(status).render('organizer/manage', {
    title: event.name,
    ...helpers,
    event,
    values: values ?? formValues(event),
    errors,
    error,
  });
}

organizerRouter.get('/', async (req, res, next) => {
  try {
    const events = await repo.listByOrganizer(pool, res.locals.currentUser.id);
    res.render('organizer/index', { title: 'Área do organizador', ...helpers, events });
  } catch (err) {
    next(err);
  }
});

organizerRouter.get('/eventos/novo', (req, res) => {
  res.render('organizer/new', { title: 'Novo evento', values: {}, errors: {} });
});

organizerRouter.post('/eventos/novo', async (req, res, next) => {
  const { values, data, errors } = validateEvent(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(422).render('organizer/new', { title: 'Novo evento', values, errors });
  }
  try {
    const event = await repo.insertEvent(pool, res.locals.currentUser.id, data);
    res.redirect(302, `/organizador/eventos/${event.id}`);
  } catch (err) {
    next(err);
  }
});

const showManage = (req, res) => renderManage(res, 200);
organizerRouter.get('/eventos/:id', loadOwnedEvent, attachDashboard, showManage);
// `curl -L -X POST` reenvia o POST ao seguir o 302 do PRG: o destino também responde a POST, só exibindo a página.
organizerRouter.post('/eventos/:id', loadOwnedEvent, attachDashboard, showManage);

organizerRouter.post('/eventos/:id/editar', loadOwnedEvent, attachDashboard, async (req, res, next) => {
  if (res.locals.event.status === 'cancelled') return renderCancelled(res);
  const { values, data, errors } = validateEvent(req.body);
  if (Object.keys(errors).length > 0) return renderManage(res, 422, { values, errors });
  try {
    // R03: lotação comparada às vagas ocupadas sob o lock da linha do evento (mesmo lock da compra).
    const outcome = await withTransaction(async (client) => {
      const locked = await repo.findOwnedForUpdate(client, req.params.id, res.locals.currentUser.id);
      if (!locked) return { notFound: true };
      if (locked.status === 'cancelled') return { cancelled: true };
      const { occupied } = await getSeats(client, locked.id);
      if (data.capacity < occupied) return { occupied };
      await repo.updateEvent(client, locked.id, data);
      return { ok: true };
    });
    if (outcome.notFound) return renderNotFound(res);
    if (outcome.cancelled) return renderCancelled(res);
    if (!outcome.ok) {
      return renderManage(res, 422, {
        values,
        errors: { capacity: capacityBelowOccupiedMessage(outcome.occupied) },
      });
    }
    res.redirect(302, `/organizador/eventos/${req.params.id}`);
  } catch (err) {
    next(err);
  }
});

organizerRouter.post('/eventos/:id/publicar', loadOwnedEvent, attachDashboard, async (req, res, next) => {
  try {
    const published = await repo.publishEvent(pool, res.locals.event.id);
    if (!published) {
      const current = await repo.findOwned(pool, res.locals.event.id, res.locals.currentUser.id);
      if (current?.status === 'cancelled') return renderCancelled(res);
    }
    res.redirect(302, `/organizador/eventos/${res.locals.event.id}`);
  } catch (err) {
    next(err);
  }
});
