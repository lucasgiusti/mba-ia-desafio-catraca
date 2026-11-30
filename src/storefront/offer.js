// Oferta de compra de cada evento da vitrine (F04), conforme as vagas e quem está vendo.
// 'sold_out' (sem vaga, qualquer papel) | 'form' (participante) | 'login' (visitante) | 'none' (organizador).
export function decideOffer(available, user) {
  if (available <= 0) return 'sold_out';
  if (!user) return 'login';
  if (user.role === 'participant') return 'form';
  return 'none';
}
