// Worker do gateway: aplica a resposta decidida na compra quando o instante de efetivação chega.
// A guarda status = 'pending' faz a resposta tardia ser descartada para ingresso que já mudou
// (ex.: cancelado/estornado por F05). Só diminui a ocupação (pending -> declined) ou a mantém
// (pending -> confirmed), então roda sem o lock do evento sem risco para R07.
import { pool } from '../db.js';

// Devolve a quantidade de ingressos resolvidos.
export async function resolveDueTickets(db = pool) {
  const { rowCount } = await db.query(
    `UPDATE tickets
     SET status = CASE gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END
     WHERE status = 'pending' AND gateway_resolve_at <= now()`,
  );
  return rowCount;
}

// Inicia o polling; devolve stop() (async: espera a execução em andamento terminar).
// Execuções não se sobrepõem: a próxima só é agendada quando a anterior termina.
export function startGatewayWorker({ db = pool, intervalMs = 500 } = {}) {
  let stopped = false;
  let timer = null;
  let running = Promise.resolve();

  const tick = () => {
    running = resolveDueTickets(db)
      .catch((err) => console.error('gateway-worker:', err.message))
      .finally(() => {
        if (!stopped) timer = setTimeout(tick, intervalMs);
      });
  };
  timer = setTimeout(tick, intervalMs);

  return async function stop() {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
