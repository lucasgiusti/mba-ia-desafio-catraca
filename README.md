# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). MVP construído em modo agente a partir de `docs/brief.md`. Agentes de código: comecem pelo [AGENTS.md](AGENTS.md).

## Como rodar

Pré-requisitos: Docker com Compose v2 e Git. Nenhum outro runtime, nenhuma chave de pagamento e nenhum arquivo `.env` (o gateway de pagamento é simulado).

| Ação | Comando |
|---|---|
| Subir (constrói, migra, carrega a seed e espera ficar saudável) | `./scripts/up.sh` |
| Derrubar (encerra tudo que a subida iniciou) | `./scripts/down.sh` |
| Gates (checagem de sintaxe + testes automatizados em ambiente isolado) | `./scripts/gates.sh` |

## Endereços

- `$WEB` (produto): `http://localhost:4100`
- `$API` (API de parceiros): `http://localhost:4100`

## Credenciais

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `org.a@catraca.dev` | `catraca123` |
| Organizador B | `org.b@catraca.dev` | `catraca123` |
| Participante da seed | `participante@catraca.dev` | `catraca123` |

Chave de parceiro: `catraca-parceiro-2026`, enviada no cabeçalho `X-Api-Key`.
