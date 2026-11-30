// Acesso SQL a eventos. Toda função recebe `client` (pool ou client de transação).
import { newId } from '../ids.js';
import { OCCUPIED_SQL, availableFrom } from './seats.js';

const COLUMNS = `id, organizer_id, name, venue, starts_at, capacity, price_cents, status, created_at, updated_at`;

function toEvent(row) {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    venue: row.venue,
    startsAt: row.starts_at,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// values: { name, venue, startsAt: Date, capacity, priceCents }
export async function insertEvent(client, organizerId, values) {
  const { rows } = await client.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUMNS}`,
    [newId('evt_'), organizerId, values.name, values.venue, values.startsAt, values.capacity, values.priceCents],
  );
  return toEvent(rows[0]);
}

export async function listByOrganizer(client, organizerId) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, created_at`,
    [organizerId],
  );
  return rows.map(toEvent);
}

export async function findOwned(client, id, organizerId) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`,
    [id, organizerId],
  );
  return rows[0] ? toEvent(rows[0]) : null;
}

// Trava a linha do evento do dono (primeiro comando da transação).
export async function findOwnedForUpdate(client, id, organizerId) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`,
    [id, organizerId],
  );
  return rows[0] ? toEvent(rows[0]) : null;
}

// Trava a linha do evento, sem filtro de dono (compra F03, cancelamento F05).
export async function findEventForUpdate(client, eventId) {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM events WHERE id = $1 FOR UPDATE`, [eventId]);
  return rows[0] ? toEvent(rows[0]) : null;
}

export async function updateEvent(client, id, values) {
  await client.query(
    `UPDATE events
     SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6, updated_at = now()
     WHERE id = $1`,
    [id, values.name, values.venue, values.startsAt, values.capacity, values.priceCents],
  );
}

// draft -> published; devolve true se mudou (já publicado: false, sem efeito).
export async function publishEvent(client, id) {
  const { rowCount } = await client.query(
    `UPDATE events SET status = 'published', updated_at = now() WHERE id = $1 AND status = 'draft'`,
    [id],
  );
  return rowCount > 0;
}

// Eventos à venda (publicados), por starts_at, com vagas disponíveis.
export async function listOnSaleEvents(client) {
  const { rows } = await client.query(
    `SELECT e.id, e.name, e.starts_at, e.venue, e.price_cents, e.capacity, e.status,
            ${OCCUPIED_SQL} AS occupied
     FROM events e LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.status = 'published'
     GROUP BY e.id
     ORDER BY e.starts_at, e.created_at`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    startsAt: r.starts_at,
    venue: r.venue,
    priceCents: r.price_cents,
    available: availableFrom(r),
  }));
}
