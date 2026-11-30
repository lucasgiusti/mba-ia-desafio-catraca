#!/usr/bin/env sh
# Prepara, no produto no ar (./scripts/up.sh), uma cópia nova dos eventos de fixture do contrato de F07
# e imprime os ids como atribuições de shell. Uso: eval "$(./scripts/fixtures-f07.sh)"
# Todos de org.a@catraca.dev, publicados, início no mês seguinte (30 dias à frente às 21:00):
#   EP_VAZIO        -> "Painel Vazio", lotação 5, R$ 20,00, sem ingressos
#   EP_MISTO        -> lotação 10, R$ 100,00, 6 ingressos com gateway_resolve_at nulo (o worker não os altera):
#                      confirmed 10000 com checked_in=true; confirmed 15000; pending 10000; declined 10000;
#                      refunded 10000; cancelled 10000 (check-in marcado direto no banco)
#   EP_LOTACAO, EP_RECEITA -> lotação 2, R$ 100,00     EP_RAJADA -> lotação 5, R$ 10,00
#   EP_LENTO, EP_RECUSA, EP_CANAIS -> lotação 5, R$ 20,00     EP_CANCELAMENTO -> lotação 5, R$ 50,00
# Os eventos sem ingressos recebem as compras na hora (API de parceiros / vitrine), pelos tempos do gateway.
cd "$(dirname "$0")/.." || exit 1
docker compose exec -T db psql -U catraca -d catraca -At -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE TEMP TABLE fx AS
SELECT k, 'evt_' || substr(md5(random()::text), 1, 12) AS id, cap, price,
       CASE k WHEN 'EP_VAZIO' THEN 'Painel Vazio' ELSE 'F07 ' || k || ' ' || to_char(clock_timestamp(), 'HH24MISS') END AS name
FROM (VALUES ('EP_VAZIO', 5, 2000), ('EP_MISTO', 10, 10000), ('EP_LOTACAO', 2, 10000), ('EP_RECEITA', 2, 10000),
             ('EP_RAJADA', 5, 1000), ('EP_LENTO', 5, 2000), ('EP_RECUSA', 5, 2000), ('EP_CANAIS', 5, 2000),
             ('EP_CANCELAMENTO', 5, 5000)) AS v(k, cap, price);
INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
SELECT fx.id, u.id, fx.name, 'Teatro Central',
       (((now() AT TIME ZONE 'America/Sao_Paulo')::date + 30) + time '21:00') AT TIME ZONE 'America/Sao_Paulo',
       fx.cap, fx.price, 'published'
FROM fx, users u WHERE u.email = 'org.a@catraca.dev';
INSERT INTO tickets (id, event_id, code, status, price_cents, buyer_email, channel, checked_in)
SELECT 'tkt_' || substr(md5(random()::text), 1, 12), fx.id, upper(substr(md5(random()::text), 1, 8)),
       t.status, t.price, 'fixture@example.com', 'partner', t.checked_in
FROM fx, (VALUES ('confirmed', 10000, true), ('confirmed', 15000, false), ('pending', 10000, false),
                 ('declined', 10000, false), ('refunded', 10000, false), ('cancelled', 10000, false))
         AS t(status, price, checked_in)
WHERE fx.k = 'EP_MISTO';
SELECT string_agg(k || '=' || id, ' ') FROM fx;
SQL
