// Formato fixo do contrato da API de parceiros.
const OFFSET_MS = -3 * 3600 * 1000;

// Date -> "2026-12-05T21:00:00-03:00" (fuso único America/Sao_Paulo, sem horário de verão)
export function toIsoSaoPaulo(date) {
  return `${new Date(new Date(date).getTime() + OFFSET_MS).toISOString().slice(0, 19)}-03:00`;
}

// Evento de listOnSaleEvents -> item de GET /api/partner/events
export function toPartnerEvent(event) {
  return {
    id: event.id,
    name: event.name,
    startsAt: toIsoSaoPaulo(event.startsAt),
    priceCents: event.priceCents,
    availableSeats: event.available,
  };
}

// Ingresso de findTicketById -> corpo de GET /api/partner/tickets/{id}
export function toPartnerTicket(ticket) {
  return {
    ticketId: ticket.id,
    code: ticket.code,
    eventId: ticket.eventId,
    status: ticket.status,
    checkedIn: ticket.checkedIn,
  };
}
