// Painel do evento (R12): contagens por status dos ingressos dos dois canais + vagas de F02, no mesmo snapshot.
import { getSeats } from '../events/seats.js';

const DASHBOARD_SQL = `
  SELECT
    count(*) FILTER (WHERE status = 'confirmed')                      AS confirmed,
    count(*) FILTER (WHERE status = 'pending')                        AS pending,
    count(*) FILTER (WHERE status = 'confirmed' AND checked_in)       AS checkins,
    count(*) FILTER (WHERE status = 'refunded')                       AS refunded,
    coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0) AS revenue_cents
  FROM tickets
  WHERE event_id = $1`;

// getDashboard(pool, eventId) -> { confirmed, pending, checkins, availableSeats, revenueCents, refunded }
// Receita: só preço gravado (price_cents) dos confirmados; estornado, cancelado, recusado e pendente nunca somam.
export async function getDashboard(pool, eventId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await client.query(DASHBOARD_SQL, [eventId]);
    const seats = await getSeats(client, eventId);
    await client.query('COMMIT');
    const r = rows[0];
    return {
      confirmed: Number(r.confirmed),
      pending: Number(r.pending),
      checkins: Number(r.checkins),
      availableSeats: seats ? seats.available : 0,
      revenueCents: Number(r.revenue_cents),
      refunded: Number(r.refunded),
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // conexão já perdida; o erro original é o que importa
    }
    throw err;
  } finally {
    client.release();
  }
}
