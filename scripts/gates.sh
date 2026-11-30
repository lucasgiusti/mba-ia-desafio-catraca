#!/usr/bin/env sh
# Gates do projeto: checagem de sintaxe + suíte automatizada contra um Postgres efêmero,
# no projeto compose isolado catraca-gates (fixo com -p: nem COMPOSE_PROJECT_NAME o desvia para o produto).
cd "$(dirname "$0")/.." || exit 1

cleanup() {
  docker compose -p catraca-gates -f compose.test.yaml down -v --remove-orphans >/dev/null 2>&1
}
trap cleanup EXIT INT TERM

docker compose -p catraca-gates -f compose.test.yaml run --rm --build tests
status=$?
exit "$status"
