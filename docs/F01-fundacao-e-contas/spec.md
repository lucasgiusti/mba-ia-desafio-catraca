# Spec: Fundação e contas

## 1. Visão técnica

**O quê:** o esqueleto técnico da Catraca e as contas de usuário. A feature entrega a aplicação Node 22 (Express 4 + EJS, JavaScript ESM sem build) com PostgreSQL 16 orquestrados por docker compose; os três comandos do harness (`./scripts/up.sh`, `./scripts/down.sh`, `./scripts/gates.sh`); o mecanismo de migrações versionadas com a migração `001_users.sql`; a seed idempotente com dois organizadores e um participante; sessão em cookie assinado; cadastro de participante, entrada e saída; os middlewares de acesso `requireOrganizer` e `requireParticipant`; o layout base (cabeçalho/rodapé); `AGENTS.md`, `CLAUDE.md` e o README mínimo (como rodar, endereços, credenciais).

**Por quê:** todas as outras features (F02–F07) se encaixam nesse esqueleto: usam `src/config.js`, `src/db.js` (pool e transação), o runner de migrações, o gerador de IDs, os partials de layout, os middlewares de acesso e o ambiente de testes dos gates. Fixar essas convenções aqui evita que features construídas em paralelo divirjam em layout, sessão ou forma de testar. O harness (subir, derrubar, gates, seed) é também o que o avaliador usa para exercitar todos os contratos.

**Escopo:**

**Incluído:**
- Scaffolding: `package.json`, `package-lock.json`, `Dockerfile`, `compose.yaml`, `compose.test.yaml`, `.dockerignore`.
- Scripts `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh` (executáveis).
- `src/server.js`, `src/app.js`, `src/config.js`, `src/db.js`, `src/ids.js`, `src/migrate.js`, `src/migrations/001_users.sql`, `src/seed.js`.
- Módulo `src/auth/` (senha, rotas de cadastro/entrada/saída, middlewares).
- Views: `views/partials/header.ejs`, `views/partials/footer.ejs`, `views/auth/cadastro.ejs`, `views/auth/entrar.ejs`, `views/errors/403.ejs`, `views/errors/404.ejs`, `views/errors/500.ejs` e três páginas provisórias (`views/home.ejs`, `views/organizer/index.ejs`, `views/participant/tickets.ejs`) que F02 e F04 substituem.
- Endpoint `GET /health`.
- `AGENTS.md`, `CLAUDE.md`, `README.md` (seções "Como rodar", "Endereços" e "Credenciais").
- `test/helpers.js` e os testes de F01.
- Contrato de entrada consumido: nenhum (F01 não tem dependências).
- Contratos de saída providos: contas de organizador da seed (identificador `usr_...`, nome, e-mail, papel `organizer`) para F02; contas de participante (identificador, nome, e-mail, papel `participant`), criadas por `/cadastro` ou pela seed, para F04; sessão com `userId`, `name` e `role`; middlewares `requireOrganizer` e `requireParticipant`.

**Adiado / fora desta feature:**
- Vitrine real, lista de eventos do organizador e página de gestão (F02); "Meus ingressos" real (F04). F01 entrega apenas páginas provisórias nesses endereços para que o acesso e o redirecionamento pós-login funcionem.
- Seções do README "Mapa dos artefatos", "Decisões" e "Regras de entrega" (fim do projeto).
- Recuperação/troca de senha, edição de perfil, cadastro de organizador (fora de escopo do PRD).

### Regras de negócio (de Capacidades)

- Cadastro: nome, e-mail e senha obrigatórios (após remover espaços das pontas de nome e e-mail); e-mail em formato válido, normalizado em minúsculas e único entre as contas. Toda conta criada por `/cadastro` tem papel `participant`; qualquer campo extra enviado (ex.: `role`) é ignorado.
- Entrada única por e-mail e senha; o papel vem da conta. Saída encerra a sessão.
- Área de organizador (todo caminho sob `/organizador`) restrita ao papel `organizer` (R13): sem sessão → `302 /entrar`; participante → `403` com a página de acesso negado, sem conteúdo da área.
- `/meus-ingressos` restrito ao papel `participant`: sem sessão → `302 /entrar`; organizador → `403`.
- Seed idempotente: cria ou mantém A, B e o participante; nunca duplica nem altera contas existentes.
- Nenhuma chave de pagamento existe na configuração; a chave de parceiro tem default documentado.

### Fluxos de UX (de Experiência)

- `/cadastro`: campos "Nome", "E-mail", "Senha" e botão "Criar conta". Sucesso cria a conta, abre a sessão e redireciona para `/`. Erro reapresenta o formulário (status 422) com a mensagem junto ao campo e os valores digitados de nome e e-mail preservados (a senha nunca é reapresentada).
- `/entrar`: campos "E-mail", "Senha" e botão "Entrar". Organizador → `/organizador`; participante → `/`. Erro reapresenta o formulário (status 401) com `E-mail ou senha inválidos` e o e-mail preservado.
- Cabeçalho (todas as páginas): sem sessão, links "Entrar" e "Criar conta"; com sessão, o nome do usuário e o botão "Sair" (formulário `POST /sair`); participante vê o link "Meus ingressos"; organizador vê o link "Área do organizador".

## 2. Impacto na arquitetura

Componentes afetados (todos novos):

- Harness: `compose.yaml`, `compose.test.yaml`, `Dockerfile`, `scripts/*.sh`.
- Processo: `src/server.js` → `src/migrate.js` → `src/seed.js` → `src/app.js`.
- Infra compartilhada: `src/config.js`, `src/db.js`, `src/ids.js`.
- Auth: `src/auth/password.js`, `src/auth/users.js`, `src/auth/routes.js`, `src/auth/middleware.js`.
- Views: `views/partials/*`, `views/auth/*`, `views/errors/*`, páginas provisórias.

```mermaid
graph TD
    U[Navegador ou curl] -->|"http://localhost:3000"| APP["app (container Node 22)"]
    subgraph compose["projeto compose catraca"]
        APP --> SRV["src/server.js"]
        SRV -->|1. migra| MIG["src/migrate.js + src/migrations/*.sql"]
        SRV -->|2. semeia| SEED["src/seed.js"]
        SRV -->|3. escuta| EXP["src/app.js (Express)"]
        EXP --> SES["cookie-session"]
        EXP --> MW["src/auth/middleware.js"]
        EXP --> AR["src/auth/routes.js"]
        AR --> USR["src/auth/users.js"]
        USR --> DBM["src/db.js (pool pg)"]
        MIG --> DBM
        SEED --> DBM
        DBM --> PG[("db: postgres 16, volume catraca-db")]
    end
    subgraph gates["projeto compose catraca-gates (efêmero)"]
        T["tests: node --check + npm test"] --> PGT[("db efêmero")]
    end
```

## 3. Decisões técnicas

| Decisão | Abordagem escolhida | Alternativa considerada | Trade-off |
|---|---|---|---|
| Sessão | `cookie-session` (cookie assinado com `SESSION_SECRET`), nome padrão `session` (+ `session.sig`), `httpOnly`, `sameSite: 'lax'`, sem expiração (cookie de sessão do navegador) | `express-session` com store no Postgres | Sem invalidação no servidor; "Sair" zera o cookie. Aceitável no MVP local; nenhuma tabela extra |
| Conteúdo da sessão | `{ userId, name, role }` gravados no login/cadastro; `res.locals.currentUser` derivado da sessão em todo request | Reler a conta no banco a cada request | Sem query por request; nome não muda (sem edição de perfil) |
| Hash de senha | `node:crypto` `scrypt` (salt aleatório de 16 bytes, chave de 64 bytes), formato `scrypt$<salt hex>$<hash hex>`, comparação com `timingSafeEqual` | bcrypt/argon2 (dependência nativa) | Sem dependência extra; parâmetros padrão do Node |
| Runner de migrações | `src/migrate.js` próprio: lê `src/migrations/NNN_*.sql` em ordem lexicográfica, registra em `schema_migrations(version)`, cada arquivo em sua transação; aplica só os ausentes | node-pg-migrate/knex | Sem rollback (não necessário no MVP); idempotente |
| Ordem de inicialização | `server.js`: migra → seed → `listen` → inicia tarefas de fundo registradas (lista vazia em F01; F03 registra o worker do gateway) | Contêiner separado de migração | Um processo só; `--wait` só retorna após o healthcheck, que depende do `listen` |
| Healthcheck | `GET /health` executa `SELECT 1` e responde `200 {"status":"ok"}`; compose usa `wget -qO- http://localhost:3000/health` | Só `pg_isready` | Saudável = migrado, semeado e escutando |
| Encerramento | `init: true` no serviço `app` e handler de `SIGTERM` que fecha o servidor HTTP e o pool | Deixar o Docker matar após 10 s | `down` rápido e limpo |
| Testes | `node:test` + `supertest` sobre `createApp()` com banco real; `node --test --test-concurrency=1 --test-reporter=tap` | Arquivos de teste em paralelo | Arquivos compartilham um banco e resetam tabelas; serial evita interferência. Reporter TAP fixa a linha `# tests N` na saída |
| Isolamento dos gates | `compose.test.yaml` com `name: catraca-gates`, Postgres com dados em `tmpfs`, sem portas publicadas, serviço `tests` | Rodar testes contra o banco do produto | Não toca no produto em execução; sempre `down -v` ao final |
| Formato de ID | `src/ids.js` → `newId(prefix)` = prefixo + 12 caracteres `[a-z0-9]` aleatórios (`usr_`, depois `evt_`, `tkt_` em F02/F03) | UUID | IDs curtos, strings, no formato pedido pelo esqueleto |
| Páginas provisórias | F01 responde `/`, `/organizador` e `/meus-ingressos` com páginas mínimas atrás dos middlewares corretos | Esperar F02/F04 | Permite exercitar login, redirecionamentos e acesso com F01 sozinha; F02/F04 substituem a view/handler sem mudar o middleware |
| Proteção por prefixo | `app.use('/organizador', requireOrganizer)` montado antes de qualquer rota da área | Middleware rota a rota | Rotas futuras de F02/F05/F06/F07 sob `/organizador` herdam a proteção automaticamente |
| Fuso | `TZ=America/Sao_Paulo` no contêiner `app` (e no de testes) | UTC | Coerente com `startsAt` em `-03:00` exigido para F02/F03 |

### Premissas (Assumptions)

Decisões não fixadas pelo PRD nem pelo esqueleto, tomadas pelo mais simples:

1. **Nomes dos campos de formulário:** `nome`, `email`, `senha` (em `/cadastro`) e `email`, `senha` (em `/entrar`), enviados como `application/x-www-form-urlencoded`. Outras features e contratos que fazem login por curl usam esses nomes.
2. **Status HTTP dos formulários:** cadastro inválido ou e-mail duplicado → `422` com o formulário; login inválido → `401` com o formulário; sucesso → `302`.
3. **Mensagens por campo no cadastro:** `Informe o nome`, `Informe o e-mail`, `E-mail inválido`, `Informe a senha` (o PRD só exige "mensagem no campo"); duplicado → `E-mail já cadastrado` (PRD). Sem tamanho mínimo de senha (o PRD só exige obrigatória).
4. **Validação de e-mail:** após `trim` e minúsculas, casa com `^[^\s@]+@[^\s@]+\.[^\s@]+$`. A mesma regra é exportada (`isValidEmail`) para F03 validar `buyerEmail`.
5. **Corrida no cadastro:** violação da unicidade de `email` (código Postgres `23505`) é tratada como `E-mail já cadastrado`.
6. **Página 403:** título `Acesso negado` e texto `Acesso restrito a organizadores` (na área de organizador) ou `Acesso restrito a participantes` (em `/meus-ingressos`), com o cabeçalho padrão e nenhum conteúdo da área.
7. **Saída:** `POST /sair` zera a sessão e redireciona para `/` (também aceito sem sessão).
8. **Usuário logado em `/entrar` ou `/cadastro`:** o formulário é exibido normalmente (sem redirecionamento).
9. **Seed executável isoladamente:** `node src/seed.js` (também `npm run seed`) roda a seed e termina com código 0; dentro do produto: `docker compose exec -T app node src/seed.js`.
10. **Credenciais do banco:** usuário, senha e banco `catraca` (necessário para `docker compose exec -T db psql -U catraca -d catraca`).
11. **Defaults das variáveis** no compose: `SESSION_SECRET=catraca-dev-secret`, `PARTNER_API_KEY=catraca-parceiro-2026`, `GATEWAY_DELAY_SCALE=1`, `PORT=3000`, `DATABASE_URL=postgres://catraca:catraca@db:5432/catraca`. Nenhum `.env` é lido ou exigido.
12. **Arquivo de estado do projeto:** `docs/prd_progress.json` (já existente, mantido pelo fluxo de agentes, não pelo produto); o mapa do `AGENTS.md` aponta para ele.
13. **Convenções de teste e de contrato (greenfield):** dados de teste criados por SQL em `test/helpers.js` (sem pasta de fixtures; nenhuma feature precisa de arquivo estático); configuração de teste só por variáveis de ambiente em `compose.test.yaml` (sem `.env.test`); sem mocks de serviços externos (o gateway é simulado dentro do produto). Contas pré-existentes vêm da seed.
14. **Superfícies do contrato:** CLI (scripts e SQL), HTTP API (rotas de página exercitadas por curl com cookie jar), UI (navegador), Repository (conteúdo versionado: AGENTS.md, CLAUDE.md, README, ausência de chaves) e E2E (clone limpo e ciclo derrubar/subir). Sem `## Service`: os middlewares e helpers são consumidos por F02–F07 em código, mas o comportamento deles é observável pelas rotas HTTP.
15. **Gate único:** `./scripts/gates.sh`.

## 4. Componentes

**Harness e infraestrutura:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `package.json` | Novo | Manifesto | `"type": "module"`, engines Node 22; deps `express@4`, `ejs`, `pg`, `cookie-session`; devDep `supertest`; scripts `start`, `migrate`, `seed`, `check` (`node --check` em todo `.js` de `src/`, `test/`), `test` (`node --test --test-concurrency=1 --test-reporter=tap test/`) |
| `package-lock.json` | Novo | Lock | Versionado; `npm ci` no build |
| `Dockerfile` | Novo | Imagem única | `node:22-alpine`, `WORKDIR /app`, `npm ci` (inclui devDeps, usadas pelos gates), copia o código, `CMD ["node","src/server.js"]` |
| `.dockerignore` | Novo | Contexto de build | Exclui `node_modules`, `.git`, `docs` |
| `compose.yaml` | Novo | Produto | `name: catraca`; `db` (`postgres:16-alpine`, `POSTGRES_USER/PASSWORD/DB=catraca`, volume nomeado `catraca-db`, sem `ports`, healthcheck `pg_isready -U catraca -d catraca`); `app` (build `.`, `ports: ["3000:3000"]`, `init: true`, env com defaults, `TZ=America/Sao_Paulo`, healthcheck `wget` em `/health`, `depends_on: db: condition: service_healthy`) |
| `compose.test.yaml` | Novo | Gates | `name: catraca-gates`; `db` com `tmpfs: /var/lib/postgresql/data`, sem portas, healthcheck; `tests` (build `.`, `GATEWAY_DELAY_SCALE=0.01`, `DATABASE_URL` para o `db` de teste, `command: sh -c "npm run check && npm test"`, `depends_on` saudável) |
| `scripts/up.sh` | Novo | Subir | `cd` para a raiz do repo; `docker compose up -d --build --wait`; sai com o código do compose |
| `scripts/down.sh` | Novo | Derrubar | `docker compose down --remove-orphans` (mantém o volume) |
| `scripts/gates.sh` | Novo | Gates | `trap` que sempre executa `docker compose -f compose.test.yaml down -v --remove-orphans`; `docker compose -f compose.test.yaml run --rm --build tests`; sai com o código do serviço `tests` |
| `src/config.js` | Novo | Configuração | Única leitura de `process.env`: `port`, `databaseUrl`, `sessionSecret`, `partnerApiKey`, `gatewayDelayScale` (número), com os mesmos defaults do compose |
| `src/db.js` | Novo | Acesso ao banco | `pool` (`pg.Pool`), `query(text, params)`, `withTransaction(fn)` (BEGIN/COMMIT/ROLLBACK com um `client` dedicado), `closePool()` |
| `src/ids.js` | Novo | IDs | `newId(prefix)` |
| `src/migrate.js` | Novo | Migrações | `migrate()` exportado e executável direto; cria `schema_migrations` se não existir; aplica pendentes em ordem, cada uma em transação |
| `src/migrations/001_users.sql` | Novo | Schema | Tabela `users` (Seção 6) |
| `src/seed.js` | Novo | Seed | `seed()` exportado e executável direto; insere A, B e participante com `ON CONFLICT (email) DO NOTHING` |
| `src/server.js` | Novo | Entrypoint | `migrate()` → `seed()` → `createApp().listen(port)` → inicia tarefas de fundo registradas; `SIGTERM`/`SIGINT` fecham servidor e pool |
| `src/app.js` | Novo | Express | `createApp()` exportado: `view engine ejs`, `express.urlencoded`, `express.json`, `cookie-session`, `loadCurrentUser`, `GET /health`, rotas de auth, `app.use('/organizador', requireOrganizer)`, páginas provisórias, 404 e handler de erro (HTML; JSON `{"error":"internal_error"}` sob `/api`). Pontos de montagem comentados para routers de F02–F07 |

**Auth (`src/auth/`):**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/auth/password.js` | Novo | Senha | `hashPassword(plain)`, `verifyPassword(plain, stored)` |
| `src/auth/users.js` | Novo | Contas | `normalizeEmail`, `isValidEmail`, `validateRegistration({nome,email,senha})` → mapa de erros por campo, `createParticipant`, `findByEmail` |
| `src/auth/routes.js` | Novo | Rotas | `GET/POST /cadastro`, `GET/POST /entrar`, `POST /sair` |
| `src/auth/middleware.js` | Novo | Acesso | `loadCurrentUser` (sessão → `res.locals.currentUser`), `requireOrganizer`, `requireParticipant` |

**Views:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `views/partials/header.ejs` | Novo | Layout | `<!doctype html>`, `<head>`, navegação conforme sessão e papel (Seção 1, fluxos) |
| `views/partials/footer.ejs` | Novo | Layout | Fecha o documento |
| `views/auth/cadastro.ejs` | Novo | Cadastro | Formulário com erros por campo e valores preservados |
| `views/auth/entrar.ejs` | Novo | Entrada | Formulário com erro geral e e-mail preservado |
| `views/errors/403.ejs`, `404.ejs`, `500.ejs` | Novo | Erros | Páginas com cabeçalho padrão; 404 com `Página não encontrada` (reutilizada por `loadOwnedEvent` de F02) |
| `views/home.ejs` | Novo (provisório) | Vitrine | Título "Eventos" e `Nenhum evento à venda no momento.`; F02 substitui |
| `views/organizer/index.ejs` | Novo (provisório) | Área do organizador | Título "Área do organizador"; F02 substitui pela lista de eventos |
| `views/participant/tickets.ejs` | Novo (provisório) | Meus ingressos | Título "Meus ingressos" e `Você ainda não tem ingressos.`; F04 substitui |

**Documentação de harness:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `AGENTS.md` | Novo | Porta de entrada dos agentes | Comandos (subir, derrubar, gates, seed), stack e convenções do esqueleto (layout de pastas, `config.js` como única leitura de env, SQL à mão, dono de cada migração, regra de transação com `FOR UPDATE`, textos de interface literais do PRD, gateway simulado sem chave), regras R01–R13 (texto do brief), mapa dos artefatos (`docs/brief.md`, `docs/PRD.md`, `docs/prd_progress.json`, as sete pastas `docs/F0N-*/` com `spec.md`, `plan.md`, `contract.md` e relatórios `eval-report-*.md`, `README.md`) |
| `CLAUDE.md` | Novo | Ponte | Uma linha: `Leia e siga o AGENTS.md (porta de entrada deste repositório).` |
| `README.md` | Novo | README mínimo | "Como rodar" (pré-requisitos: Docker com Compose v2, Git; comandos `./scripts/up.sh`, `./scripts/down.sh`, `./scripts/gates.sh`), "Endereços" (`$WEB` = `$API` = `http://localhost:3000`), "Credenciais" (A, B, participante da seed com senha `catraca123`; chave de parceiro `catraca-parceiro-2026`, cabeçalho `X-Api-Key`). Demais seções ficam para o fim do projeto |

**Banco:**

| Arquivo de migração | Tabelas | Operação | Observação |
|---|---|---|---|
| `src/migrations/001_users.sql` | `users` | CREATE | Dono: F01. `schema_migrations` é criada pelo runner, não por migração |

## 5. Contratos HTTP

Todas as rotas são páginas HTML server-side (exceto `/health`). Corpos de formulário em `application/x-www-form-urlencoded`. Sessão no cookie `session` (+ `session.sig`).

### `GET /health`
- **Autenticação:** nenhuma.
- **Resposta 200:**

| Campo | Tipo | Descrição |
|---|---|---|
| `status` | `string` | Sempre `"ok"` quando o banco responde |

```json
{ "status": "ok" }
```

- Banco indisponível → `503 {"status":"unavailable"}`.

### `GET /cadastro` e `POST /cadastro`
- **Autenticação:** nenhuma.
- **Requisição (POST):**

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `nome` | string | Sim | não vazio após trim | Nome exibido |
| `email` | string | Sim | não vazio; formato válido (premissa 4); único (comparação em minúsculas) | Login |
| `senha` | string | Sim | não vazia | Senha |

```
nome=Ana%20Teste&email=ana%40example.com&senha=segredo1
```

- **Sucesso:** `302 Location: /`, `Set-Cookie: session=...; session.sig=...`; conta criada com papel `participant`, sessão aberta.
- **Erros (formulário reexibido, nenhuma conta criada, sem sessão nova):**

| Situação | HTTP | Mensagem exibida |
|---|---|---|
| Nome vazio | 422 | `Informe o nome` |
| E-mail vazio | 422 | `Informe o e-mail` |
| E-mail mal formado | 422 | `E-mail inválido` |
| Senha vazia | 422 | `Informe a senha` |
| E-mail já cadastrado (inclusive em corrida) | 422 | `E-mail já cadastrado` |

### `GET /entrar` e `POST /entrar`
- **Autenticação:** nenhuma.
- **Requisição (POST):** `email` (string, normalizado), `senha` (string).

```
email=org.a%40catraca.dev&senha=catraca123
```

- **Sucesso:** `302` com `Location: /organizador` (papel `organizer`) ou `Location: /` (papel `participant`); `Set-Cookie: session=...`.
- **Erros:**

| Situação | HTTP | Mensagem exibida |
|---|---|---|
| E-mail inexistente, senha errada ou campo vazio | 401 | `E-mail ou senha inválidos` |

### `POST /sair`
- **Autenticação:** opcional. Zera a sessão; `302 Location: /`.

### `GET /` (provisório), `GET /organizador` (provisório), `GET /meus-ingressos` (provisório)

| Rota | Sem sessão | Participante | Organizador |
|---|---|---|---|
| `/` | 200 | 200 | 200 |
| `/organizador` e qualquer `/organizador/*` | `302 /entrar` | `403` (página de acesso negado) | 200 (ou a rota de F02) |
| `/meus-ingressos` | `302 /entrar` | 200 | `403` |

### Erros gerais
- Rota inexistente → `404` com `views/errors/404.ejs`.
- Exceção não tratada → `500` com `views/errors/500.ejs` (HTML) ou `{"error":"internal_error"}` sob `/api`.

## 6. Modelo de dados

**Tabela: `users`** (migração `001_users.sql`)

| Coluna | Tipo | Nulo | Default | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | — (gerado na aplicação: `usr_` + 12 `[a-z0-9]`) | Chave primária |
| `name` | `text` | Não | — | Nome exibido |
| `email` | `text` | Não | — | E-mail em minúsculas |
| `password_hash` | `text` | Não | — | `scrypt$<salt>$<hash>` |
| `role` | `text` | Não | — | `organizer` ou `participant` |
| `created_at` | `timestamptz` | Não | `now()` | Criação |

**Restrições:**

| Restrição | Tipo | Definição | Propósito |
|---|---|---|---|
| `users_pkey` | PRIMARY KEY | `id` | Identificador |
| `users_email_key` | UNIQUE | `email` | Unicidade de e-mail (alvo do `ON CONFLICT (email)` da seed) |
| `users_role_check` | CHECK | `role IN ('organizer','participant')` | Papéis válidos |

**Tabela de controle: `schema_migrations`** (criada pelo runner)

| Coluna | Tipo | Nulo | Default | Descrição |
|---|---|---|---|---|
| `version` | `text` | Não | — | Nome do arquivo (`001_users.sql`), chave primária |
| `applied_at` | `timestamptz` | Não | `now()` | Aplicação |

**Migração (forma):**

```sql
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('organizer','participant')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**Seed (dados):**

| Nome | E-mail | Senha | Papel |
|---|---|---|---|
| `Organizadora A` | `org.a@catraca.dev` | `catraca123` | `organizer` |
| `Organizador B` | `org.b@catraca.dev` | `catraca123` | `organizer` |
| `Participante Seed` | `participante@catraca.dev` | `catraca123` | `participant` |

Inserção com `INSERT ... ON CONFLICT (email) DO NOTHING`; o hash é calculado a cada execução, mas contas existentes não são alteradas. Nenhum evento na seed.

## 7. Estratégia de testes

Todos os testes rodam dentro de `./scripts/gates.sh`, contra o Postgres efêmero de `compose.test.yaml`, em série.

**Estrutura:**

| Arquivo | Tipo | Alvo | Meta |
|---|---|---|---|
| `test/helpers.js` | Suporte | Todas as features | `setupDb()` (aplica `migrate()` uma vez por processo), `resetDb()` (TRUNCATE de todas as tabelas de `public` exceto `schema_migrations`, com `CASCADE`), `createUser({role,...})` por SQL, `agent()` (supertest agent sobre `createApp()` que mantém cookies), `loginAs(agent, email, senha)` |
| `test/f01-harness.test.js` | Integração | migrações, seed, `/health` | Idempotência e saúde |
| `test/f01-auth.test.js` | Integração | cadastro, entrada, saída, cabeçalho | Fluxos e erros |
| `test/f01-access.test.js` | Integração | `requireOrganizer`, `requireParticipant` | Matriz de acesso |
| `test/f01-password.test.js` | Unidade | `password.js`, `users.js` | Hash e validação |

**`test/f01-harness.test.js`:**

| Função de teste | Descrição | Asserções |
|---|---|---|
| `migrate é idempotente` | `migrate()` duas vezes | sem erro; `schema_migrations` tem uma linha por arquivo |
| `seed cria as três contas` | banco vazio + `seed()` | 3 contas com e-mails e papéis da tabela da Seção 6 |
| `seed roda duas vezes sem duplicar` | `seed()` duas vezes | sem erro; exatamente uma conta por e-mail da seed |
| `seed não altera conta existente` | conta da seed com hash alterado + `seed()` | hash inalterado |
| `health responde ok` | `GET /health` | 200, `{status:"ok"}` |

**`test/f01-auth.test.js`:**

| Função de teste | Descrição | Asserções |
|---|---|---|
| `cadastro válido cria participante e abre sessão` | POST `/cadastro` | 302 `/`; conta com papel `participant`, e-mail em minúsculas, senha com hash; `GET /` mostra nome e "Sair" |
| `cadastro ignora campo role` | POST com `role=organizer` | conta criada com `participant` |
| `cadastro com e-mail duplicado` | e-mail da seed, também com maiúsculas | 422, `E-mail já cadastrado`; contagem de contas inalterada |
| `cadastro com campo vazio` | nome, e-mail e senha vazios, um por vez | 422 e mensagem do campo; nenhuma conta |
| `cadastro com e-mail mal formado` | `ana@`, `ana.example.com` | 422, `E-mail inválido`; nenhuma conta |
| `cadastro preserva valores` | erro com nome e e-mail preenchidos | corpo contém os valores; não contém a senha |
| `entrada de organizador` | A da seed | 302 `/organizador` |
| `entrada de participante` | participante da seed | 302 `/` |
| `entrada com senha errada` | | 401, `E-mail ou senha inválidos`; sem cookie de sessão |
| `entrada com e-mail inexistente` | | 401, mesma mensagem |
| `sair encerra a sessão` | logado → POST `/sair` | 302 `/`; `GET /meus-ingressos` → 302 `/entrar` |
| `cabeçalho por papel` | anônimo, participante, organizador | links "Entrar"/"Criar conta"; "Meus ingressos"; "Área do organizador" |

**`test/f01-access.test.js`:**

| Função de teste | Descrição | Asserções |
|---|---|---|
| `organizador sem sessão redireciona` | `GET /organizador`, `GET /organizador/x` | 302 `/entrar` |
| `participante recebe 403 na área` | idem com participante | 403; corpo sem "Área do organizador" e sem "Novo evento" |
| `organizador acessa a área` | idem com A | 200 em `/organizador` |
| `meus ingressos exige participante` | anônimo / organizador / participante | 302 `/entrar` / 403 / 200 |

**`test/f01-password.test.js`:**

| Função de teste | Descrição | Asserções |
|---|---|---|
| `hash e verificação` | `hashPassword` + `verifyPassword` | senha certa → true; errada → false; hashes diferentes para a mesma senha |
| `isValidEmail` | casos válidos e inválidos | conforme premissa 4 |

**Convenções para as features seguintes:** um arquivo `test/f0N-*.test.js` por feature, sempre usando `setupDb`/`resetDb` de `test/helpers.js` e fixtures por SQL; nenhum teste depende de ordem entre arquivos.
