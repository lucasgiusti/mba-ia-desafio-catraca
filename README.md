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

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Enunciado / brief (fonte de verdade) | [`docs/brief.md`](docs/brief.md) |
| PRD: features, Consumes/Provides, grafo de dependências, waves, critérios de aceite (inclusive cross-feature) e fora de escopo | [`docs/PRD.md`](docs/PRD.md) |
| Arquivo de estado do projeto (status e relatório mais recente de cada feature) | [`docs/prd_progress.json`](docs/prd_progress.json) |
| Porta de entrada dos agentes (comandos, regras, mapa) | [`AGENTS.md`](AGENTS.md) (o [`CLAUDE.md`](CLAUDE.md) aponta para ele) |
| Skills do fluxo SDD usadas pelos agentes | [`.claude/skills/`](.claude/skills/) |

Cada feature tem uma pasta com `spec.md` (decisões técnicas), `plan.md` (plano em etapas), `contract.md` (pré-requisitos, itens verificáveis e Coverage Manifest critério → itens) e os relatórios `eval-report-<data>.md` do avaliador independente, com os screenshots ao lado.

| Feature | Wave | Pasta | Relatório de avaliação mais recente |
|---|---|---|---|
| F01 Fundação e contas | 1 | [`docs/F01-fundacao-e-contas/`](docs/F01-fundacao-e-contas/) | [`eval-report-2026-11-30T13-34-57Z.md`](docs/F01-fundacao-e-contas/eval-report-2026-11-30T13-34-57Z.md) |
| F02 Eventos, vagas e vitrine | 2 | [`docs/F02-eventos-vagas-e-vitrine/`](docs/F02-eventos-vagas-e-vitrine/) | [`eval-report-2026-11-30T13-49-59Z.md`](docs/F02-eventos-vagas-e-vitrine/eval-report-2026-11-30T13-49-59Z.md) |
| F03 Vendas, gateway e API de parceiros | 3 | [`docs/F03-vendas-gateway-e-api-de-parceiros/`](docs/F03-vendas-gateway-e-api-de-parceiros/) | [`eval-report-2026-11-30T14-04-11Z.md`](docs/F03-vendas-gateway-e-api-de-parceiros/eval-report-2026-11-30T14-04-11Z.md) |
| F04 Compra na vitrine e Meus ingressos | 4 | [`docs/F04-compra-na-vitrine-e-meus-ingressos/`](docs/F04-compra-na-vitrine-e-meus-ingressos/) | [`eval-report-2026-11-30T14-19-16Z.md`](docs/F04-compra-na-vitrine-e-meus-ingressos/eval-report-2026-11-30T14-19-16Z.md) |
| F05 Cancelamento | 4 | [`docs/F05-cancelamento/`](docs/F05-cancelamento/) | [`eval-report-2026-11-30T14-27-58Z.md`](docs/F05-cancelamento/eval-report-2026-11-30T14-27-58Z.md) |
| F06 Check-in | 5 | [`docs/F06-check-in/`](docs/F06-check-in/) | [`eval-report-2026-11-30T14-42-16Z.md`](docs/F06-check-in/eval-report-2026-11-30T14-42-16Z.md) |
| F07 Painel | 5 | [`docs/F07-painel/`](docs/F07-painel/) | [`eval-report-2026-11-30T14-48-37Z.md`](docs/F07-painel/eval-report-2026-11-30T14-48-37Z.md) |

### PRs das waves paralelas

As waves 4 e 5 foram implementadas em paralelo, cada feature na sua branch e no seu worktree (`git worktree`), por agentes rodando ao mesmo tempo, e integradas à `main` por PR (merge commit, sem squash). Em cada wave, o primeiro commit de cada PR é anterior ao último commit do outro (aba *Commits* de cada PR).

| Wave | PR | Feature | Conflito no merge |
|---|---|---|---|
| 4 | [#4](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/4) | F04 Compra na vitrine e Meus ingressos | — (entrou primeiro) |
| 4 | [#5](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/5) | F05 Cancelamento | `src/app.js` (imports dos routers), resolvido no commit de merge |
| 5 | [#6](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/6) | F06 Check-in | — (entrou primeiro) |
| 5 | [#7](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/7) | F07 Painel | `AGENTS.md` (tabela de comandos), resolvido no commit de merge |

As waves sequenciais também entraram por PR: [#1](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/1) (F01), [#2](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/2) (F02), [#3](https://github.com/lucasgiusti/mba-ia-desafio-catraca/pull/3) (F03).

## Decisões

**Stack: Node 22 + Express + EJS + PostgreSQL 16, tudo em Docker Compose.** A máquina do avaliador tem só Docker, Git e Node LTS. Um único app Node com páginas renderizadas no servidor (sem build de front, sem framework de SPA), SQL escrito à mão com `pg` e testes com `node:test`. É a menor superfície que cobre o brief, e todos os agentes trabalham no mesmo esqueleto. O PostgreSQL entra porque a garantia de R07 depende de lock de linha transacional.

**R07 sob concorrência.** Toda compra roda numa transação que começa com `SELECT ... FROM events WHERE id = $1 FOR UPDATE`. O lock da linha do evento serializa as compras do mesmo evento. Em `READ COMMITTED`, cada compra liberada do lock conta as vagas ocupadas (pendentes + confirmados) com um snapshot novo e só insere o ingresso se houver vaga. Sem vaga, responde `409 sold_out` sem gravar nada. O mesmo lock protege a edição de lotação (R03), o cancelamento (R11) e o check-in. Como foi provado:
- nos gates, um teste dispara 30 compras HTTP simultâneas em lotação 5, em 10 eventos novos, e exige 5×202, 25×409 e 5 ingressos gravados;
- uma mutação de controle (trocar o `FOR UPDATE` por `SELECT` simples) faz esse teste falhar;
- o comando do passo 15 foi rodado contra o produto no ar em mais de 20 eventos novos, sempre com `5 202` / `25 409`.

**Resposta assíncrona do gateway.** O gateway simulado (`src/sales/gateway.js`) decide no momento da compra, pelo final do cartão, o resultado (aprovado/recusado) e o instante da resposta (2–5 s ou 30–40 s). As duas coisas ficam gravadas no ingresso (`gateway_outcome`, `gateway_resolve_at`), e a compra responde `202 pending` na hora. Um worker dentro do app (`src/sales/gateway-worker.js`, a cada 500 ms) aplica as respostas vencidas com `UPDATE tickets SET status = ... WHERE status = 'pending' AND gateway_resolve_at <= now()`. A guarda `status = 'pending'` garante R11: resposta que chega depois do cancelamento não muda ingresso `cancelled` ou `refunded`. O estado fica no banco, então sobrevive a restart. O atraso só é reduzido nos testes automatizados (`GATEWAY_DELAY_SCALE`); o modo padrão segue a tabela do brief.

**Avaliação isolada do implementador.** O fluxo usa as skills do curso (`prd-writer`, `spec-writer`, `implement-feature`, `evaluator`, `fix-runner`), copiadas em `.claude/skills/`:
- Cada feature foi implementada por um agente (Claude Code, `claude-opus-5-5`) e avaliada contra o próprio `contract.md` por **outro** agente: um subagente novo, de contexto vazio, que recebe só a skill `evaluator`, o contrato e o repositório, nunca a conversa do implementador.
- O avaliador exercitou cada item com evidência (curl, navegador via Playwright, SQL, gates) e gravou um relatório novo com data, commit avaliado, ferramenta e modelo.
- O orquestrador commitou o relatório num commit próprio, que nunca foi alterado depois.
- Ao final, um terceiro agente independente rodou o Fluxo do avaliador completo na `main`, a partir de um clone limpo do GitHub.

## Regras de entrega

- Um projeto por repositório: este repositório contém só o Catraca.
- Tudo está na branch `main`.
- Os PRs da wave paralela (#4, #5, #6, #7) continuam visíveis no GitHub, com a lista de commits de cada um. As branches podem ser apagadas depois do merge.
