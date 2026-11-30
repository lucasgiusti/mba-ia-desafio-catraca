#!/usr/bin/env sh
# Prepara, no produto no ar (./scripts/up.sh), uma cópia nova dos eventos do contrato de F05
# e imprime os ids como atribuições de shell. Uso: eval "$(./scripts/fixtures-f05.sh)"
# Todos de org.a@catraca.dev, lotação 5, R$ 50,00, início 30 dias à frente às 21:00, sem ingressos:
#   EV_PUBLICADO  -> published         EV_RASCUNHO -> draft
#   EV_CANCELADO  -> cancelled (nome único "Cancelado <timestamp>"; sem ingressos, equivale a
#                    publicar e cancelar); EV_CANCELADO_NOME traz o nome
#   EV_INGRESSOS, EV_TARDIO, E3 -> published (as compras pela API de parceiros são feitas na hora,
#                    pelos tempos do gateway)
cd "$(dirname "$0")/.." || exit 1
docker compose exec -T db psql -U catraca -d catraca -At -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE TEMP TABLE fx AS
SELECT k, 'evt_' || substr(md5(random()::text), 1, 12) AS id,
       CASE k WHEN 'EV_RASCUNHO' THEN 'draft' WHEN 'EV_CANCELADO' THEN 'cancelled' ELSE 'published' END AS status,
       CASE k WHEN 'EV_CANCELADO' THEN 'Cancelado ' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
              ELSE 'F05 ' || k || ' ' || to_char(clock_timestamp(), 'HH24MISS') END AS name
FROM unnest(ARRAY['EV_PUBLICADO','EV_RASCUNHO','EV_CANCELADO','EV_INGRESSOS','EV_TARDIO','E3']) AS k;
INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
SELECT fx.id, u.id, fx.name, 'Teatro Central',
       (((now() AT TIME ZONE 'America/Sao_Paulo')::date + 30) + time '21:00') AT TIME ZONE 'America/Sao_Paulo',
       5, 5000, fx.status
FROM fx, users u WHERE u.email = 'org.a@catraca.dev';
SELECT string_agg(k || '=' || id, ' ') || ' EV_CANCELADO_NOME="' || max(name) FILTER (WHERE k = 'EV_CANCELADO') || '"' FROM fx;
SQL
