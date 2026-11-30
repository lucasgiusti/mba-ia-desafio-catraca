// Validação do formulário de evento (R01). Campos: name, startsAt, venue, capacity, price.
export const MESSAGES = {
  name: 'Informe o nome do evento',
  venue: 'Informe o local',
  startsAtRequired: 'Informe a data e hora de início',
  startsAtPast: 'A data de início precisa estar no futuro',
  capacity: 'A lotação deve ser um número inteiro maior ou igual a 1',
  price: 'O preço deve ser maior que zero',
};

const INT_MAX = 2147483647;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

// "2027-01-15T21:00" (interpretado em -03:00) -> Date | null (formato ou data inválidos)
export function parseStartsAt(raw) {
  const m = DATETIME_RE.exec(String(raw ?? '').trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return null;
  const utc = Date.UTC(y, mo - 1, d, h + 3, mi);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return new Date(utc);
}

// "100,00" | "100.5" | "100" -> centavos inteiros; null se inválido ou <= 0
export function parsePrice(raw) {
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(String(raw ?? '').trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > INT_MAX) return null;
  return cents;
}

// "2" -> 2; null se não inteiro, < 1 ou fora do intervalo do banco
export function parseCapacity(raw) {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  if (n < 1 || n > INT_MAX) return null;
  return n;
}

// Campo repetido no corpo (vira array no urlencoded): vale a última ocorrência.
function field(v) {
  return String((Array.isArray(v) ? v[v.length - 1] : v) ?? '').trim();
}

// body -> { values (texto como enviado, para re-renderizar), data (normalizado), errors }
export function validateEvent(body, now = new Date()) {
  const b = body || {};
  const values = {
    name: field(b.name),
    venue: field(b.venue),
    startsAt: field(b.startsAt),
    capacity: field(b.capacity),
    price: field(b.price),
  };
  const errors = {};
  if (values.name.length < 1 || values.name.length > 200) errors.name = MESSAGES.name;
  if (values.venue.length < 1 || values.venue.length > 200) errors.venue = MESSAGES.venue;
  const startsAt = parseStartsAt(values.startsAt);
  if (!startsAt) errors.startsAt = MESSAGES.startsAtRequired;
  else if (startsAt.getTime() <= now.getTime()) errors.startsAt = MESSAGES.startsAtPast;
  const capacity = parseCapacity(values.capacity);
  if (capacity === null) errors.capacity = MESSAGES.capacity;
  const priceCents = parsePrice(values.price);
  if (priceCents === null) errors.price = MESSAGES.price;
  const data = { name: values.name, venue: values.venue, startsAt, capacity, priceCents };
  return { values, data, errors };
}

export function capacityBelowOccupiedMessage(occupied) {
  return `A lotação não pode ser menor que as vagas ocupadas (${occupied})`;
}
