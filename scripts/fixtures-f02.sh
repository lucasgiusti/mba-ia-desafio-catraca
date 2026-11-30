#!/usr/bin/env sh
# Prepara, no produto no ar (./scripts/up.sh), uma cópia nova dos eventos de fixture do contrato de F02
# e imprime os ids como atribuições de shell. Uso: eval "$(./scripts/fixtures-f02.sh)"
#   RASCUNHO  -> "Evento Secreto A" (draft, Bar do Zé, lotação 2, R$ 100,00, sem ingressos)
#   PUBLICADO -> "Show Publicado A" (published, Teatro Central, lotação 2, R$ 100,00, sem ingressos)
#   OCUPADO   -> "Evento Ocupado A" (published, Galpão, lotação 5, R$ 100,00, 4 ingressos:
#                1 pending, 1 confirmed, 1 declined, 1 refunded; inseridos direto em tickets)
# Todos de org.a@catraca.dev, início 30 dias à frente às 21:00 (America/Sao_Paulo).
cd "$(dirname "$0")/.." || exit 1
docker compose exec -T db psql -U catraca -d catraca -At -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE TEMP TABLE fx AS
SELECT 'evt_' || substr(md5(random()::text), 1, 12) AS rascunho,
       'evt_' || substr(md5(random()::text), 1, 12) AS publicado,
       'evt_' || substr(md5(random()::text), 1, 12) AS ocupado,
       (((now() AT TIME ZONE 'America/Sao_Paulo')::date + 30) + time '21:00') AT TIME ZONE 'America/Sao_Paulo' AS starts,
       (SELECT id FROM users WHERE email = 'org.a@catraca.dev') AS org;
INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
SELECT rascunho, org, 'Evento Secreto A', 'Bar do Zé', starts, 2, 10000, 'draft' FROM fx
UNION ALL SELECT publicado, org, 'Show Publicado A', 'Teatro Central', starts, 2, 10000, 'published' FROM fx
UNION ALL SELECT ocupado, org, 'Evento Ocupado A', 'Galpão', starts, 5, 10000, 'published' FROM fx;
INSERT INTO tickets (id, event_id, code, status, price_cents, buyer_email, channel)
SELECT 'tkt_' || substr(md5(random()::text), 1, 12), fx.ocupado,
       upper(substr(md5(random()::text), 1, 8)), s, 10000, 'fixture@example.com', 'partner'
FROM fx, unnest(ARRAY['pending','confirmed','declined','refunded']) AS s;
SELECT 'RASCUNHO=' || rascunho || ' PUBLICADO=' || publicado || ' OCUPADO=' || ocupado FROM fx;
SQL
