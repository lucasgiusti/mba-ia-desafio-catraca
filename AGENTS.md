# AGENTS.md

Porta de entrada dos agentes neste repositório. Leia antes de qualquer mudança.

A Catraca vende ingressos para eventos pequenos. A fonte de verdade dos requisitos é `docs/brief.md`; o PRD (`docs/PRD.md`) divide o produto em features F01–F07, cada uma com spec, plano e contrato.

## Comandos

| Ação | Comando | Observação |
|---|---|---|
| Subir | `./scripts/up.sh` | Constrói a imagem, sobe `db` + `app` (projeto compose `catraca`), aplica migrações e seed e espera ficar saudável. Produto em `http://localhost:4100` |
| Derrubar | `./scripts/down.sh` | Encerra tudo que a subida iniciou (contêineres e rede); mantém o volume do banco |
| Gates | `./scripts/gates.sh` | `node --check` em todo `.js` + suíte `node --test` contra Postgres efêmero no projeto compose isolado `catraca-gates`; sempre derruba o projeto de gates ao final |
| Seed | `docker compose exec -T app node src/seed.js` | Idempotente; também roda em toda subida |
| Migrações | `docker compose exec -T app node src/migrate.js` | Idempotente; também roda em toda subida |
| SQL | `docker compose exec -T db psql -U catraca -d catraca` | Usuário, senha e banco `catraca` |
| Fixtures de F02 | `eval "$(./scripts/fixtures-f02.sh)"` | Com o produto no ar: cria cópias novas dos eventos do contrato de F02 e exporta `RASCUNHO`, `PUBLICADO`, `OCUPADO` |
| Fixtures de F05 | `eval "$(./scripts/fixtures-f05.sh)"` | Com o produto no ar: cria cópias novas dos eventos do contrato de F05 e exporta `EV_PUBLICADO`, `EV_RASCUNHO`, `EV_CANCELADO` (+ `EV_CANCELADO_NOME`), `EV_INGRESSOS`, `EV_TARDIO`, `E3` |
| Fixtures de F06 | `eval "$(./scripts/fixtures-f06.sh)"` | Com o produto no ar (~5 s): cria `EV_CHK`, `EV_B`, `EV_CANC` (cancelado pelo botão depois de receber `T_REF` e `T_CANC`), o ingresso da vitrine `T_VIT` (código `VITRINE1`) e compra pela API `T_OK`, `T_ESP`, `T_ISO`, `T_UI`, `T_B`, `T_DEC`; exporta cada id e `<NOME>_CODE` |
| Fixtures de F07 | `eval "$(./scripts/fixtures-f07.sh)"` | Com o produto no ar: cria cópias novas dos eventos do contrato de F07 e exporta `EP_VAZIO` ("Painel Vazio"), `EP_MISTO` (6 ingressos por SQL, um com check-in), `EP_LOTACAO`, `EP_RECEITA`, `EP_RAJADA`, `EP_LENTO`, `EP_RECUSA`, `EP_CANAIS`, `EP_CANCELAMENTO` |

Nenhum Node é necessário na máquina para rodar o produto: tudo roda em contêiner. Nenhum arquivo `.env` é lido ou exigido.

Teste local lado a lado (outro worktree já usando a porta 4100): `COMPOSE_PROJECT_NAME=catraca-<feature> APP_PORT=<porta> ./scripts/up.sh` e o mesmo prefixo no `./scripts/down.sh`. O padrão do produto não muda. Gates em paralelo noutro worktree: `GATES_PROJECT=catraca-gates-<feature> ./scripts/gates.sh`.

## Stack e convenções do esqueleto

- Node 22, Express 4, EJS, JavaScript ESM sem build; PostgreSQL 16 via `pg`; sessão em cookie assinado (`cookie-session`, cookie `session` + `session.sig`) com `{ userId, name, role }`.
- Layout de pastas:
  - `src/server.js` — entrypoint: migra → seed → `listen` → inicia as tarefas de fundo registradas em `backgroundTasks`.
  - `src/app.js` — `createApp()`; monte os routers das features nos pontos comentados.
  - `src/config.js` — **única** leitura de `process.env`. Nada mais lê o ambiente.
  - `src/db.js` — `pool`, `query(text, params)`, `withTransaction(fn)`, `closePool()`.
  - `src/ids.js` — `newId(prefix)` (`usr_`, `evt_`, `tkt_` + 12 `[a-z0-9]`).
  - `src/migrate.js` + `src/migrations/NNN_*.sql` — migrações versionadas, aplicadas em ordem, cada uma em sua transação, registradas em `schema_migrations`.
  - `src/auth/` — senha (`scrypt`), contas, rotas de `/cadastro`, `/entrar`, `/sair` e middlewares `loadCurrentUser`, `requireOrganizer`, `requireParticipant`.
  - `src/events/` (F02) — `seats.js` (`getSeats`, regra R05), `repository.js` (eventos, `listOnSaleEvents`, `findEventForUpdate`), `ownership.js` (`loadOwnedEvent`, 404 sem dados), `validation.js`, `format.js` (`R$ 1.234,56`, `dd/mm/aaaa HH:MM`), `routes.js` (área de organizador), `showcase.js` (vitrine `/`).
  - `src/sales/` (F03) — `purchase.js` (`purchaseTicket`, único caminho de compra, usado pela API e pela vitrine), `errors.js` (`PurchaseError`: `invalid_card`, `event_not_available`, `sold_out`), `gateway.js` (gateway simulado, decisão na compra), `gateway-worker.js` (aplica a resposta a cada 500 ms, só em ingresso `pending`), `tickets.js` (`findTicketById`).
  - `src/cancellation/` (F05) — `cancel-event.js` (`cancelEvent`: lock do evento, `published → cancelled`, `confirmed → refunded`, `pending → cancelled` na mesma transação; erros `EVENT_CANCELLED`/`EVENT_NOT_PUBLISHED`), `routes.js` (`POST /organizador/eventos/:id/cancelar`: 303 → gestão, 409 com a mensagem). Edição e publicação de evento cancelado → 409 `Evento cancelado não pode ser alterado`.
  - `src/dashboard/` (F07) — `dashboard.js` (`getDashboard(pool, eventId)`: agregação por status sobre `tickets` dos dois canais + `getSeats` numa transação `REPEATABLE READ`; Receita = soma de `price_cents` só dos `confirmed`), `format.js` (`formatBRL`), `middleware.js` (`attachDashboard`, depois de `loadOwnedEvent` nas rotas da página de gestão; põe `res.locals.dashboard`). O partial `_dashboard.ejs` só é incluído quando `dashboard` existe; valores com `data-painel`.
  - `src/partner-api/` (F03) — `/api/partner/*`: chave `X-Api-Key` antes do corpo; ordem de erros 401 → 422 → 404 → 409.
  - Página de gestão `views/organizer/manage.ejs`: encaixes `_cancel.ejs` (F05), `_checkin.ejs` (F06), `_dashboard.ejs` (F07); cartão da vitrine `views/partials/_event-card.ejs` recebe `available` (F04).
  - `views/partials/header.ejs` e `footer.ejs` — layout de toda página (`<%- include('partials/header') %>`); `views/errors/403|404|500.ejs`.
  - `test/helpers.js` — `setupDb`, `resetDb`, `createUser`, `agent`, `loginAs`, `closeDb`; um arquivo `test/f0N-*.test.js` por feature, dados de teste por SQL, sem dependência de ordem entre arquivos.
- SQL escrito à mão (sem ORM). Nunca edite uma migração já commitada: crie a próxima. Dono de cada migração: `001_users.sql` (F01), `002_events_tickets.sql` (F02), `003_gateway.sql` (F03).
- Concorrência: toda operação que lê vagas e depois grava (compra, mudança de lotação, cancelamento) roda em `withTransaction` com `SELECT ... FROM events WHERE id = $1 FOR UPDATE` como primeiro comando, no mesmo `client`. Isso garante R07 sob compras simultâneas (provado por `test/f03-concurrency.test.js`, 10 rajadas de 30 compras em lotação 5); a resposta do gateway muda status só de ingresso `pending`.
- Toda rota sob `/organizador` já está protegida por `app.use('/organizador', requireOrganizer)`; rotas novas da área só precisam ser montadas depois dele.
- Textos de interface e códigos de erro da API são os literais do PRD/brief (ex.: `Ingressos esgotados`, `sold_out`, `Entrada liberada`). Não parafraseie.
- Formulários: `application/x-www-form-urlencoded`; campos de conta `nome`, `email`, `senha`.
- Gateway de pagamento simulado dentro do produto, sem nenhuma chave; `GATEWAY_DELAY_SCALE` (1 no produto, 0.01 nos gates) só encurta atrasos em teste; nunca mude o valor do produto no `compose.yaml`.
- Fuso: `TZ=America/Sao_Paulo` nos contêineres.
- Commits em pt-BR, `feat(F0N): ...`, um por fase do plano da feature.

## Regras do produto (brief)

- **R01.** Um evento tem nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (em reais, maior que zero). A data de início precisa estar no futuro, ao criar e ao editar.
- **R02.** Todo evento nasce como rascunho. Só evento publicado e não cancelado aparece na vitrine e na listagem da API de parceiros e aceita compras.
- **R03.** A lotação nunca pode ficar menor que as vagas ocupadas (R05). Mudança de preço vale só para as compras feitas depois dela.
- **R04.** Cada evento tem uma página de gestão com endereço (URL) próprio, onde o organizador edita, publica, cancela, faz o check-in e vê o painel.
- **R05.** Vagas ocupadas são os ingressos pendentes mais os confirmados. Vagas disponíveis são a lotação menos as vagas ocupadas; em evento cancelado, são zero.
- **R06.** Cada compra é de um ingresso, feita pelo participante na vitrine ou pelo parceiro na API. A compra nasce pendente, já ocupa vaga e é respondida sem esperar o gateway.
- **R07.** Sem vaga disponível, a compra é recusada: a vitrine exibe `Ingressos esgotados` (no lugar da compra ou como resposta à tentativa) e a API responde `sold_out`. As vagas ocupadas nunca passam da lotação, nem com compras simultâneas.
- **R08.** Quando o gateway aprova, o ingresso fica confirmado. Quando recusa, fica recusado e a vaga é liberada.
- **R09.** Cada ingresso tem um código único, usado no check-in. Em "Meus ingressos", o participante vê o evento, o status e o código de cada ingresso que comprou.
- **R10.** Na página de gestão do evento, o organizador informa o código de um ingresso. A primeira situação verdadeira da lista, seguindo a ordem, define a mensagem exibida. Em evento cancelado, a mensagem `Evento cancelado` pode aparecer no lugar do campo de check-in; se o campo continuar disponível, vale a lista.
  1. O código não existe ou é de outro evento: `Ingresso inválido para este evento`
  2. O evento está cancelado: `Evento cancelado`
  3. O ingresso não está confirmado: `Ingresso não confirmado`
  4. O ingresso já passou pelo check-in: `Ingresso já utilizado`
  5. Nenhuma das anteriores: `Entrada liberada`
- **R11.** O organizador pode cancelar um evento publicado, e o cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais e não pode ser editado nem republicado. Em até 10 segundos, os ingressos confirmados passam a estornados e os pendentes a cancelados. Resposta do gateway que chegue depois não muda o status de nenhum deles.
- **R12.** A página de gestão mostra o painel do evento, contando as vendas da vitrine e da API: Confirmados (inclusive os que já passaram pelo check-in), Pendentes, Check-ins (confirmados que já passaram pelo check-in), Vagas disponíveis (conforme R05), Receita (soma do valor pago pelos confirmados, com o preço vigente no momento de cada compra) e Estornados.
- **R13.** Na área de organizador, cada organizador só vê e opera os próprios eventos, inclusive quando acessa diretamente o endereço da página de gestão de um evento de outro organizador. Participante e visitante não acessam a área de organizador.

Status do ingresso (rótulo na interface / valor na API): pendente `pending`, confirmado `confirmed`, recusado `declined`, cancelado `cancelled`, estornado `refunded`. Check-in não é status: é o campo `checkedIn`.

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Brief (fonte de verdade) | `docs/brief.md` |
| PRD (features, dependências, waves, critérios de aceite) | `docs/PRD.md` |
| Arquivo de estado do projeto | `docs/prd_progress.json` |
| README (como rodar, endereços, credenciais) | `README.md` |
| F01 Fundação e contas | `docs/F01-fundacao-e-contas/` |
| F02 Eventos, vagas e vitrine | `docs/F02-eventos-vagas-e-vitrine/` |
| F03 Vendas, gateway e API de parceiros | `docs/F03-vendas-gateway-e-api-de-parceiros/` |
| F04 Compra na vitrine e Meus ingressos | `docs/F04-compra-na-vitrine-e-meus-ingressos/` |
| F05 Cancelamento | `docs/F05-cancelamento/` |
| F06 Check-in | `docs/F06-check-in/` |
| F07 Painel | `docs/F07-painel/` |
| Skills do fluxo SDD (prd-writer, spec-writer, implement-feature, evaluator, fix-runner) | `.claude/skills/` |

Cada pasta de feature contém `spec.md` (decisões técnicas), `plan.md` (plano em etapas), `contract.md` (contrato que o avaliador exercita) e os relatórios de avaliação `eval-report-*.md`. Relatório commitado nunca é alterado: cada avaliação gera um novo.
