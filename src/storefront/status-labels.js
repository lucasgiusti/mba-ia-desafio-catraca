// Rótulo de interface de cada status de ingresso (valor da API -> pt-BR).
export const STATUS_LABELS = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status;
}
