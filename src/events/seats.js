// Regra de vagas (R05): ocupadas = pending + confirmed; disponíveis = lotação − ocupadas (0 se cancelado).

// Expressão SQL de ocupadas para consultas com `tickets t` em LEFT JOIN e GROUP BY por evento.
export const OCCUPIED_SQL = `count(t.id) FILTER (WHERE t.status IN ('pending','confirmed'))::int`;

export function availableFrom({ capacity, occupied, status }) {
  return status === 'cancelled' ? 0 : capacity - occupied;
}

// getSeats(client, eventId) -> { capacity, occupied, available } | null (evento inexistente)
export async function getSeats(client, eventId) {
  const { rows } = await client.query(
    `SELECT e.capacity, e.status, ${OCCUPIED_SQL} AS occupied
     FROM events e LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.id = $1
     GROUP BY e.id`,
    [eventId],
  );
  if (rows.length === 0) return null;
  const { capacity, occupied } = rows[0];
  return { capacity, occupied, available: availableFrom(rows[0]) };
}
