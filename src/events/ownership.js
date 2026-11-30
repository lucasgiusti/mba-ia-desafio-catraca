import { pool } from '../db.js';
import { findOwned } from './repository.js';

export function renderNotFound(res) {
  // A página de não encontrado nunca recebe dados do evento (R13).
  return res.status(404).render('errors/404', { title: 'Página não encontrada' });
}

// Carrega em res.locals.event o evento :id do organizador da sessão; inexistente ou alheio -> 404.
export async function loadOwnedEvent(req, res, next) {
  try {
    const event = await findOwned(pool, req.params.id, res.locals.currentUser.id);
    if (!event) return renderNotFound(res);
    res.locals.event = event;
    next();
  } catch (err) {
    next(err);
  }
}
