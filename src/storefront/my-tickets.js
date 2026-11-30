// "Meus ingressos" (R09): só ingressos vinculados à conta (user_id); compras da API nunca entram.
import { statusLabel } from './status-labels.js';

export async function listTicketsByUser(client, userId) {
  const { rows } = await client.query(
    `SELECT t.code, t.status, e.name AS event_name
     FROM tickets t JOIN events e ON e.id = t.event_id
     WHERE t.user_id = $1
     ORDER BY t.created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({ eventName: r.event_name, statusLabel: statusLabel(r.status), code: r.code }));
}
