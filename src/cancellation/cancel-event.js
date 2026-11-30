// Cancelamento de evento (R11): numa única transação, com a linha do evento travada (mesmo lock da
// compra de F03 e da edição de F02), o evento passa a 'cancelled', os ingressos confirmados a
// 'refunded' e os pendentes a 'cancelled'. 'declined' não muda. Resposta tardia do gateway não
// desfaz nada: o worker de F03 só altera ingresso 'pending'.
import { withTransaction } from '../db.js';
import { findEventForUpdate } from '../events/repository.js';

export const CANCELLED_MESSAGE = 'Evento cancelado não pode ser alterado';
export const NOT_PUBLISHED_MESSAGE = 'Só evento publicado pode ser cancelado';

// Erro de estado do cancelamento. code: 'EVENT_CANCELLED' | 'EVENT_NOT_PUBLISHED' | 'EVENT_NOT_FOUND'.
export class CancelError extends Error {
  constructor(code) {
    super(code);
    this.name = 'CancelError';
    this.code = code;
  }
}

// cancelEvent(eventId) -> { refunded, cancelled } (quantidade de ingressos encerrados).
export async function cancelEvent(eventId) {
  return withTransaction(async (client) => {
    const event = await findEventForUpdate(client, eventId);
    if (!event) throw new CancelError('EVENT_NOT_FOUND');
    if (event.status === 'cancelled') throw new CancelError('EVENT_CANCELLED');
    if (event.status !== 'published') throw new CancelError('EVENT_NOT_PUBLISHED');

    await client.query(`UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1`, [eventId]);
    const { rows } = await client.query(
      `UPDATE tickets
       SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
       WHERE event_id = $1 AND status IN ('pending', 'confirmed')
       RETURNING status`,
      [eventId],
    );
    return {
      refunded: rows.filter((r) => r.status === 'refunded').length,
      cancelled: rows.filter((r) => r.status === 'cancelled').length,
    };
  });
}
