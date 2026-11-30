#!/usr/bin/env sh
# Derruba tudo que ./scripts/up.sh iniciou (mantém o volume do banco).
cd "$(dirname "$0")/.." || exit 1
docker compose down --remove-orphans
