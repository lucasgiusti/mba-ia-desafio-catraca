// Encaixe do painel (F07) na página de gestão: roda depois de loadOwnedEvent (evento alheio já virou 404).
import { pool } from '../db.js';
import { getDashboard } from './dashboard.js';
import { formatBRL } from './format.js';

export async function attachDashboard(req, res, next) {
  try {
    const dashboard = await getDashboard(pool, res.locals.event.id);
    res.locals.dashboard = { ...dashboard, revenue: formatBRL(dashboard.revenueCents) };
    next();
  } catch (err) {
    next(err);
  }
}
