// Formatação da Receita do painel (F07): centavos -> "R$ 1.234,56", com espaço comum (U+0020) após "R$".
import { formatCents } from '../events/format.js';

// 0 -> "R$ 0,00"; 35000 -> "R$ 350,00"; 125000 -> "R$ 1.250,00"
export function formatBRL(cents) {
  return formatCents(cents);
}
