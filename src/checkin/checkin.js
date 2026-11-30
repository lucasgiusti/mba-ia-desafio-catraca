// Check-in (R10): a primeira situação verdadeira da lista, na ordem, define o resultado.
// Roda no client de uma transação; o lock da linha do evento serializa o check-in com o
// cancelamento (F05) e com outros check-ins do mesmo evento.

// checkInTicket(client, eventId, rawCode) -> 'invalid' | 'event_cancelled' | 'not_confirmed' | 'already_used' | 'admitted'
export async function checkInTicket(client, eventId, rawCode) {
  const code = typeof rawCode === 'string' ? rawCode.trim() : '';

  const { rows: events } = await client.query('SELECT id, status FROM events WHERE id = $1 FOR UPDATE', [eventId]);
  const event = events[0];
  if (!event || code === '') return 'invalid';

  const { rows: tickets } = await client.query(
    'SELECT id, status, checked_in FROM tickets WHERE code = $1 AND event_id = $2',
    [code, eventId],
  );
  const ticket = tickets[0];
  if (!ticket) return 'invalid';
  if (event.status === 'cancelled') return 'event_cancelled';
  if (ticket.status !== 'confirmed') return 'not_confirmed';
  if (ticket.checked_in) return 'already_used';

  const { rowCount } = await client.query(
    `UPDATE tickets SET checked_in = true
     WHERE id = $1 AND status = 'confirmed' AND checked_in = false RETURNING id`,
    [ticket.id],
  );
  return rowCount === 1 ? 'admitted' : 'already_used';
}
