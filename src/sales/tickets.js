// Leitura de ingresso por id (qualquer canal).

// findTicketById(db, ticketId) -> { id, code, eventId, status, checkedIn } | null
export async function findTicketById(db, ticketId) {
  const { rows } = await db.query(
    'SELECT id, code, event_id, status, checked_in FROM tickets WHERE id = $1',
    [ticketId],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  return { id: r.id, code: r.code, eventId: r.event_id, status: r.status, checkedIn: r.checked_in };
}
