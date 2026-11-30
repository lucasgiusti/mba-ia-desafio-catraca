#!/usr/bin/env sh
# Sobe o produto (db + app): constrói a imagem, aplica migrações e seed e espera ficar saudável.
cd "$(dirname "$0")/.." || exit 1
docker compose up -d --build --wait
