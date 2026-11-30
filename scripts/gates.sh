#!/usr/bin/env sh
# Gates do projeto: checagem de sintaxe + suíte automatizada contra um Postgres efêmero,
# no projeto compose isolado catraca-gates (fixo com -p: nem COMPOSE_PROJECT_NAME o desvia para o produto; GATES_PROJECT só para worktrees em paralelo).
cd "$(dirname "$0")/.." || exit 1

cleanup() {
  docker compose -p "${GATES_PROJECT:-catraca-gates}" -f compose.test.yaml down -v --remove-orphans >/dev/null 2>&1
}
trap cleanup EXIT INT TERM

docker compose -p "${GATES_PROJECT:-catraca-gates}" -f compose.test.yaml run --rm --build tests
status=$?
exit "$status"
