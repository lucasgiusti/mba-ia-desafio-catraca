#!/usr/bin/env sh
# Prepara, no produto no ar (./scripts/up.sh), uma cópia nova das fixtures do contrato de F06 e
# imprime os ids e códigos como atribuições de shell. Uso: eval "$(./scripts/fixtures-f06.sh)"
# Honra COMPOSE_PROJECT_NAME e APP_PORT (default 4100), como o ./scripts/up.sh.
#   EV_CHK  -> evento de A, published, lotação 10, R$ 10,00, início um mês à frente às 21:00
#   EV_B    -> evento de B, published, lotação 1, R$ 20,00, início um mês à frente às 21:00
#   EV_CANC -> evento de A, published, recebe T_REF (cartão ...0001, aguardado até confirmed) e
#              T_CANC (cartão ...0003, pending) e é cancelado pelo POST do botão "Cancelar evento"
#   T_VIT   -> ingresso de EV_CHK inserido direto em tickets: storefront, participante da seed,
#              confirmed, sem check-in, preço 1000, código VITRINE1 (se VITRINE1 já existe, é
#              reapontado para o EV_CHK novo e volta a confirmed sem check-in)
#   T_OK, T_ESP, T_ISO, T_UI (EV_CHK) e T_B (EV_B): comprados pela API com ...0001, já confirmed
#   T_DEC   -> comprado pela API com ...0004 (fica declined entre 30 s e 40 s após a compra)
# Cada ingresso X exporta X (ticketId) e X_CODE. T_PEN (cartão ...0003, pending só até ~30 s) é
# comprado na hora do item que o usa: curl -X POST "$API/api/partner/events/$EV_CHK/purchases" ...
cd "$(dirname "$0")/.." || exit 1
API="http://localhost:${APP_PORT:-4100}"
KEY=catraca-parceiro-2026

sql() { docker compose exec -T db psql -U catraca -d catraca -At -v ON_ERROR_STOP=1 -q "$@"; }

eval "$(sql <<'SQL'
CREATE TEMP TABLE fx AS
SELECT k, 'evt_' || substr(md5(random()::text), 1, 12) AS id,
       CASE k WHEN 'EV_B' THEN 'org.b@catraca.dev' ELSE 'org.a@catraca.dev' END AS owner,
       CASE k WHEN 'EV_B' THEN 1 ELSE 10 END AS capacity,
       CASE k WHEN 'EV_B' THEN 2000 ELSE 1000 END AS price,
       'F06 ' || k || ' ' || to_char(clock_timestamp(), 'HH24MISS') AS name
FROM unnest(ARRAY['EV_CHK','EV_B','EV_CANC']) AS k;
INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
SELECT fx.id, u.id, fx.name, 'Teatro Central',
       (((now() AT TIME ZONE 'America/Sao_Paulo')::date + interval '1 month') + time '21:00') AT TIME ZONE 'America/Sao_Paulo',
       fx.capacity, fx.price, 'published'
FROM fx JOIN users u ON u.email = fx.owner;
INSERT INTO tickets (id, event_id, code, status, price_cents, buyer_email, user_id, channel, checked_in)
SELECT 'tkt_' || substr(md5(random()::text), 1, 12), fx.id, 'VITRINE1', 'confirmed', 1000,
       u.email, u.id, 'storefront', false
FROM fx, users u WHERE fx.k = 'EV_CHK' AND u.email = 'participante@catraca.dev'
ON CONFLICT (code) DO UPDATE
  SET event_id = EXCLUDED.event_id, status = 'confirmed', checked_in = false, price_cents = 1000,
      buyer_email = EXCLUDED.buyer_email, user_id = EXCLUDED.user_id, channel = 'storefront';
SELECT string_agg(k || '=' || id, ' ') FROM fx;
SELECT 'T_VIT=' || id || ' T_VIT_CODE=' || code FROM tickets WHERE code = 'VITRINE1';
SQL
)"

# buy NOME EVENTO FINAL_DO_CARTAO -> exporta NOME e NOME_CODE
buy() {
  body=$(curl -s -X POST "$API/api/partner/events/$2/purchases" -H "X-Api-Key: $KEY" \
    -H 'Content-Type: application/json' -d "{\"buyerEmail\":\"f06@example.com\",\"cardNumber\":\"400000000000$3\"}")
  id=$(printf '%s' "$body" | sed -n 's/.*"ticketId":"\([^"]*\)".*/\1/p')
  code=$(printf '%s' "$body" | sed -n 's/.*"code":"\([^"]*\)".*/\1/p')
  [ -n "$id" ] || { echo "compra falhou ($1): $body" >&2; exit 1; }
  eval "$1=$id; $1_CODE=$code"
  OUT="$OUT $1=$id $1_CODE=$code"
}

OUT="EV_CHK=$EV_CHK EV_B=$EV_B EV_CANC=$EV_CANC T_VIT=$T_VIT T_VIT_CODE=$T_VIT_CODE"
buy T_OK "$EV_CHK" 0001
buy T_ESP "$EV_CHK" 0001
buy T_ISO "$EV_CHK" 0001
buy T_UI "$EV_CHK" 0001
buy T_DEC "$EV_CHK" 0004
buy T_B "$EV_B" 0001
buy T_REF "$EV_CANC" 0001
buy T_CANC "$EV_CANC" 0003

# Espera os ...0001 confirmarem (máx. 4,5 s pelo brief) antes de cancelar EV_CANC.
i=0
while [ "$(sql -c "SELECT count(*) FROM tickets WHERE id IN ('$T_OK','$T_ESP','$T_ISO','$T_UI','$T_B','$T_REF') AND status = 'confirmed'")" != 6 ]; do
  i=$((i + 1)); [ "$i" -le 30 ] || { echo "ingressos ...0001 não confirmaram" >&2; exit 1; }
  sleep 0.5
done

# Cancela EV_CANC pelo formulário do botão "Cancelar evento", com a sessão de A.
jar=$(mktemp)
curl -s -o /dev/null -c "$jar" -X POST "$API/entrar" --data-urlencode 'email=org.a@catraca.dev' --data-urlencode 'senha=catraca123'
status=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -X POST "$API/organizador/eventos/$EV_CANC/cancelar")
rm -f "$jar"
[ "$status" = 303 ] || { echo "cancelamento de EV_CANC falhou: $status" >&2; exit 1; }

echo "$OUT"
