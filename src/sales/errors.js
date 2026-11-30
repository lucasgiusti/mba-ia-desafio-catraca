// Erro de domínio da compra. code: 'invalid_card' | 'event_not_available' | 'sold_out'.
export class PurchaseError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PurchaseError';
    this.code = code;
  }
}
