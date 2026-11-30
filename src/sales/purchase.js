// Serviço de compra de um ingresso (API de parceiros em F03; vitrine em F04).
//
// R07: a transação começa com SELECT ... FROM events WHERE id = $1 FOR UPDATE. Compras do mesmo
// evento esperam nesse lock; a seguinte só conta as vagas (getSeats, no mesmo client) depois do
// COMMIT da anterior e, em READ COMMITTED, enxerga o ingresso que ela gravou. Assim as vagas
// ocupadas nunca passam da lotação, nem com compras simultâneas.
import { randomInt } from 'node:crypto';
import { config } from '../config.js';
import { withTransaction } from '../db.js';
import { newId } from '../ids.js';
import { findEventForUpdate } from '../events/repository.js';
import { getSeats } from '../events/seats.js';
import { decide } from './gateway.js';
import { PurchaseError } from './errors.js';

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const CODE_ATTEMPTS = 5;

export const CARD_RE = /^\d{16}$/;

// Código de check-in (R09): 8 caracteres [A-Z0-9].
export function generateCode() {
  let out = '';
  for (let i = 0; i < 8; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

// purchaseTicket({ eventId, buyerEmail, cardNumber, userId, channel }) -> { ticketId, code, status: 'pending' }
// Erros: PurchaseError('invalid_card' | 'event_not_available' | 'sold_out'); nenhum deixa ingresso gravado.
export async function purchaseTicket(
  { eventId, buyerEmail, cardNumber, userId = null, channel },
  { codeGenerator = generateCode } = {},
) {
  if (typeof cardNumber !== 'string' || !CARD_RE.test(cardNumber)) throw new PurchaseError('invalid_card');
  const { outcome, delayMs } = decide(cardNumber, { scale: config.gatewayDelayScale });

  return withTransaction(async (client) => {
    const event = await findEventForUpdate(client, eventId);
    if (!event || event.status !== 'published') throw new PurchaseError('event_not_available');

    const seats = await getSeats(client, eventId);
    if (seats.available <= 0) throw new PurchaseError('sold_out');

    const ticketId = newId('tkt_');
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
      const code = codeGenerator();
      const { rows } = await client.query(
        `INSERT INTO tickets
           (id, event_id, code, status, price_cents, buyer_email, user_id, channel, checked_in,
            gateway_outcome, gateway_resolve_at)
         VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, false, $8,
                 clock_timestamp() + $9 * interval '1 millisecond')
         ON CONFLICT (code) DO NOTHING
         RETURNING id`,
        [ticketId, eventId, code, event.priceCents, buyerEmail, userId, channel, outcome, delayMs],
      );
      if (rows.length > 0) return { ticketId, code, status: 'pending' };
    }
    throw new Error('não foi possível gerar um código único de ingresso');
  });
}
