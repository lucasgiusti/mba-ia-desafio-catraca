// Gateway de pagamento simulado (função pura). A resposta é decidida na compra pelo final do cartão
// e aplicada depois pelo worker (src/sales/gateway-worker.js).
//
// Faixa efetiva = [mín, máx − 0,5 s]: o worker roda a cada 500 ms, então a transição observável
// fica dentro de [mín, máx] do brief. `scale` (GATEWAY_DELAY_SCALE) só encurta os atrasos em teste.

const FAST = [2000, 4500];
const SLOW = [30000, 39500];

const RULES = {
  '0001': { outcome: 'approved', range: FAST },
  '0002': { outcome: 'declined', range: FAST },
  '0003': { outcome: 'approved', range: SLOW },
  '0004': { outcome: 'declined', range: SLOW },
};
const DEFAULT_RULE = { outcome: 'declined', range: FAST };

// decide('4000000000000001', { scale, random }) -> { outcome: 'approved'|'declined', delayMs }
export function decide(cardNumber, { scale = 1, random = Math.random } = {}) {
  const rule = RULES[String(cardNumber).slice(-4)] ?? DEFAULT_RULE;
  const [min, max] = rule.range;
  const delayMs = Math.round((min + random() * (max - min)) * scale);
  return { outcome: rule.outcome, delayMs };
}
