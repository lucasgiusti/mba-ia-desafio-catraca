-- F03: resultado decidido pelo gateway simulado na compra e instante em que o worker o aplica.
ALTER TABLE tickets
  ADD COLUMN gateway_outcome TEXT
    CONSTRAINT ck_tickets_gateway_outcome CHECK (gateway_outcome IN ('approved','declined')),
  ADD COLUMN gateway_resolve_at TIMESTAMPTZ;

CREATE INDEX ix_tickets_gateway_due ON tickets (gateway_resolve_at) WHERE status = 'pending';
