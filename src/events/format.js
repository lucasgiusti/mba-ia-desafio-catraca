// Formatação pt-BR. Fuso único America/Sao_Paulo com deslocamento fixo -03:00 (sem horário de verão).
const OFFSET_MS = -3 * 3600 * 1000;

const pad = (n) => String(n).padStart(2, '0');

function localParts(date) {
  const d = new Date(new Date(date).getTime() + OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: pad(d.getUTCMonth() + 1),
    day: pad(d.getUTCDate()),
    hour: pad(d.getUTCHours()),
    minute: pad(d.getUTCMinutes()),
  };
}

// 123456 -> "1.234,56"
export function formatAmount(cents) {
  const reais = Math.floor(cents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${reais},${pad(cents % 100)}`;
}

// 10000 -> "R$ 100,00"; 123456 -> "R$ 1.234,56"
export function formatCents(cents) {
  return `R$ ${formatAmount(cents)}`;
}

// Valor do campo de preço do formulário: 10000 -> "100,00"
export function toPriceInput(cents) {
  return `${Math.floor(cents / 100)},${pad(cents % 100)}`;
}

// Date -> "05/12/2026 21:00"
export function formatDateTime(date) {
  const p = localParts(date);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

// Date -> "2026-12-05T21:00" (valor do campo datetime-local)
export function toDateTimeLocal(date) {
  const p = localParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export const STATUS_LABELS = { draft: 'Rascunho', published: 'Publicado', cancelled: 'Cancelado' };

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status;
}
