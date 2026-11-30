# Spec: Eventos, vagas e vitrine

## 1. Visão técnica

**O quê:** o organizador da seed cria, lista, edita e publica os próprios eventos na área de organizador, e cada evento tem uma página de gestão com endereço próprio (`/organizador/eventos/:id`). A feature cria as tabelas `events` e `tickets` (esta vazia), o cálculo de vagas ocupadas e disponíveis (`getSeats`), o middleware de dono `loadOwnedEvent` e a vitrine pública em `/`, que lista só eventos publicados e não cancelados.

**Por quê:** F02 é a base de dados e de regras que todas as features seguintes consomem. A compra (F03/F04), o cancelamento (F05), o check-in (F06) e o painel (F07) leem o evento, a regra "à venda" (`status='published'`) e as vagas daqui. Por isso o cálculo de vagas é uma função única exportada, e toda decisão que depende de vagas roda sob o lock da linha do evento (`SELECT ... FOR UPDATE`), o mesmo lock que F03 usa na compra. A edição de lotação (R03) fica atômica em relação às compras do mesmo evento.

**Escopo:**

**Incluído:**
- Migração `002_events_tickets.sql` com `events` e `tickets` (+ índice `(event_id, status)`).
- Criação de evento (R01, R02): nome, data e hora de início no futuro, local, lotação inteira ≥ 1, preço em reais > 0 com até 2 casas, gravado em centavos. Nasce `draft`.
- Lista dos próprios eventos em `/organizador` com nome, data, estado e link para a gestão; botão "Novo evento".
- Página de gestão `/organizador/eventos/:id` (R04): dados do evento, formulário de edição, botão "Publicar" só em rascunho. É o ponto de encaixe de F05 (`_cancel.ejs`), F06 (`_checkin.ejs`) e F07 (`_dashboard.ejs`).
- Edição (R01, R03): em rascunho e publicado; data revalidada no futuro; lotação nunca menor que as vagas ocupadas, verificada sob lock; preço novo vale só para compras posteriores (o ingresso guarda o preço pago, coluna criada aqui e preenchida por F03).
- Publicação (R02): `draft → published`; não existe despublicar.
- Isolamento (R13): lista filtrada pelo organizador logado; gestão, edição e publicação de evento de outro organizador (ou inexistente) respondem 404 sem nenhum dado e sem efeito.
- Cálculo de vagas (R05) em `src/events/seats.js`: `occupied = pending + confirmed`; `available = cancelled ? 0 : capacity − occupied`.
- Vitrine `/` (R02), sem login: eventos publicados e não cancelados com nome, data e hora, local e preço.

**Contratos de entrada (Consome):**
- F01: conta de organizador (`users.id`, `role='organizer'`) da sessão, gravada em `events.organizer_id`; middleware `requireOrganizer` (visitante → 302 `/entrar`; participante → 403); layout `views/partials/header.ejs`/`footer.ejs`; `src/db.js` (pool + helper de transação); `src/migrate.js`.

**Contratos de saída (Provê):**
- Evento (`id`, `name`, `starts_at`, `venue`, `capacity`, `price_cents`, `status`, `organizer_id`) e a regra "à venda" = `status='published'` (F03, F04, F05, F06, F07).
- `getSeats(client, eventId)` → `{ capacity, occupied, available }` e `listOnSaleEvents(client)` → eventos à venda com `available` (F03 na listagem de parceiros, F04 na vitrine, F07 no painel).
- Tabela `tickets` vazia com evento, código, status, preço pago, e-mail do comprador, conta opcional, canal e marca de check-in (F03).
- `loadOwnedEvent` e a página de gestão `views/organizer/manage.ejs` com os três partials de encaixe (F05, F06, F07).
- Vitrine `/` renderizada por `views/vitrine.ejs` com um bloco por evento em `views/partials/_event-card.ejs`, onde F04 encaixa o formulário de compra (F04).

**Adiado / fora:**
- Cancelamento, guarda de irreversibilidade (edição/publicação de evento cancelado) e botão "Cancelar evento": F05.
- Compra, código de ingresso, gateway, API de parceiros: F03. Formulário de compra e `Ingressos esgotados` na vitrine: F04. Check-in: F06. Painel: F07.
- Despublicar ou excluir evento (fora de escopo do PRD).

## 2. Impacto na arquitetura

Componentes afetados:
- `src/migrations/002_events_tickets.sql` (novo)
- `src/events/` (novo módulo): `routes.js`, `repository.js`, `validation.js`, `seats.js`, `ownership.js`, `format.js`, `showcase.js`
- `src/app.js` (modificado: monta as rotas de eventos e da vitrine)
- `views/organizer/index.ejs`, `views/organizer/new.ejs`, `views/organizer/manage.ejs`, `views/organizer/_event-form.ejs`, `views/organizer/_cancel.ejs`, `views/organizer/_checkin.ejs`, `views/organizer/_dashboard.ejs` (novos; os três últimos vazios), `views/vitrine.ejs`, `views/partials/_event-card.ejs`, `views/404.ejs` (novos)

```mermaid
graph TD
    V[Visitante] --> S["GET / (showcase.js)"]
    O[Organizador] --> RO["requireOrganizer (F01)"]
    RO --> R["src/events/routes.js"]
    R --> OW["loadOwnedEvent (ownership.js)"]
    R --> VAL["validation.js"]
    OW --> REPO["repository.js"]
    R --> REPO
    R --> SEATS["seats.js getSeats"]
    S --> REPO
    REPO --> DB[(PostgreSQL events/tickets)]
    SEATS --> DB
    R --> M["views/organizer/manage.ejs"]
    M --> P["partials _cancel/_checkin/_dashboard (F05/F06/F07)"]
    S --> VT["views/vitrine.ejs + _event-card.ejs (F04 encaixa compra)"]
    F03["F03 compra e API"] -.-> SEATS
    F03 -.-> REPO
```

## 3. Decisões técnicas

| Decisão | Abordagem escolhida | Alternativa considerada | Trade-off |
|---|---|---|---|
| Atomicidade da edição de lotação (R03) | Transação: `SELECT ... FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE`, depois `getSeats` e `UPDATE` na mesma transação | `UPDATE ... WHERE capacity_nova >= (subconsulta de ocupadas)` sem lock | O lock é o mesmo da compra (F03) e do cancelamento (F05), então as três operações se serializam por evento com um mecanismo só; custo: uma transação curta por edição |
| Vagas | Função única `getSeats` com `count(*) filter (where status in ('pending','confirmed'))`; listagens usam a mesma expressão agregada em `LEFT JOIN` | Coluna desnormalizada `occupied` em `events` | Sem estado duplicado para manter sincronizado por F03/F05; a contagem por evento é barata com o índice `(event_id, status)` |
| Isolamento (R13) | `loadOwnedEvent` busca `WHERE id=$1 AND organizer_id=$2`; ausência → 404 com `views/404.ejs`, que não recebe nenhum dado do evento | 403 para evento de outro organizador | 404 não revela que o id existe e é o que o PRD fixa; evento inexistente e evento alheio ficam indistinguíveis |
| Data e hora | Campo `datetime-local` (`AAAA-MM-DDTHH:MM`) interpretado no fuso único `America/Sao_Paulo` (deslocamento fixo `-03:00`), gravado em `timestamptz`; exibido como `dd/mm/aaaa HH:MM` | Aceitar ISO com fuso no formulário | Formulário nativo do navegador, sem biblioteca; o Brasil não tem horário de verão, então o deslocamento fixo é exato |
| Preço | Texto aceito por `^\d+([.,]\d{1,2})?$`, convertido para centavos inteiros sem ponto flutuante; exibido como `R$ 1.234,56` | `input type=number` com float | Sem erro de arredondamento; aceita vírgula (pt-BR) e ponto |
| Publicação | `UPDATE events SET status='published' WHERE id=$1 AND status='draft'`; nenhuma linha afetada (já publicado) → volta à gestão sem mudança | Rejeitar com erro | Idempotente e simples; o caso cancelado é tratado pela guarda que F05 adiciona |
| Resposta de formulários | Sucesso → 302 para a página de gestão (PRG). Erro de validação → 422 re-renderizando o formulário com os valores enviados e a mensagem no campo | Redirecionar com flash | Sem estado de flash; a mensagem chega no mesmo request |

## 4. Componentes

**Backend:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/events/repository.js` | Novo | Acesso SQL a eventos | `insertEvent`, `listByOrganizer`, `findOwned(client, id, organizerId)`, `findOwnedForUpdate`, `updateEvent`, `publishEvent`, `listOnSaleEvents(client)` (publicados, ordenados por `starts_at`, com `available`); geração do id `evt_` + 10 caracteres `[a-z0-9]` via `node:crypto` |
| `src/events/seats.js` | Novo | Regra de vagas (R05) | `getSeats(client, eventId)` → `{capacity, occupied, available}`; expressão SQL reutilizável de ocupadas para listagens |
| `src/events/validation.js` | Novo | Validação do formulário (R01) | Normaliza e valida `name`, `venue`, `startsAt`, `capacity`, `price`; devolve `{values, errors}` com as mensagens da tabela da Seção 5; converte preço em centavos e data em `Date` |
| `src/events/ownership.js` | Novo | Middleware `loadOwnedEvent` (R13) | Carrega o evento do organizador da sessão em `res.locals.event`; inexistente ou de outro organizador → 404 com `views/404.ejs` |
| `src/events/format.js` | Novo | Formatação pt-BR | `formatCents(10000)` → `R$ 100,00`; `formatDateTime(date)` → `05/12/2026 21:00` (fuso `America/Sao_Paulo`); `toDateTimeLocal(date)` para preencher o formulário; rótulos de estado `Rascunho`/`Publicado`/`Cancelado` |
| `src/events/routes.js` | Novo | Rotas da área de organizador | `GET /organizador`, `GET/POST /organizador/eventos/novo`, `GET /organizador/eventos/:id`, `POST .../editar`, `POST .../publicar`; todas atrás de `requireOrganizer` (F01); as de `:id` atrás de `loadOwnedEvent` |
| `src/events/showcase.js` | Novo | Vitrine | `GET /` sem login, renderiza `views/vitrine.ejs` com `listOnSaleEvents` |
| `src/app.js` | Modificado | Montagem | Registra `showcase.js` e `routes.js`; substitui o placeholder de `/organizador` de F01, se houver |

**Frontend (EJS):**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `views/organizer/index.ejs` | Novo | Lista do organizador | Tabela com nome, data, estado e link "Gerenciar" para `/organizador/eventos/:id`; botão "Novo evento"; texto "Nenhum evento" quando vazia |
| `views/organizer/new.ejs` | Novo | Criação | Inclui `_event-form.ejs` com ação `POST /organizador/eventos/novo` e botão "Criar evento" |
| `views/organizer/_event-form.ejs` | Novo | Formulário compartilhado | Campos `name` (Nome), `startsAt` (Data e hora de início, `datetime-local`), `venue` (Local), `capacity` (Lotação), `price` (Preço (R$)); mensagem de erro abaixo de cada campo; valores preservados em erro |
| `views/organizer/manage.ejs` | Novo | Página de gestão (R04) | Mostra Nome, Data e hora, Local, Lotação, Preço e Estado; formulário de edição (ação `.../editar`, botão "Salvar alterações"); botão "Publicar" só em rascunho; inclui `_cancel.ejs`, `_checkin.ejs` e `_dashboard.ejs`; exibe `error` geral quando presente |
| `views/organizer/_cancel.ejs`, `_checkin.ejs`, `_dashboard.ejs` | Novo (vazios) | Encaixes | Preenchidos por F05, F06 e F07 |
| `views/vitrine.ejs` | Novo | Vitrine (R02) | Título "Eventos"; um `_event-card.ejs` por evento; "Nenhum evento à venda" quando vazia |
| `views/partials/_event-card.ejs` | Novo | Cartão do evento | `<article data-event-id="evt_...">` com nome, data e hora, local e preço; recebe `available` (não exibido por F02; usado por F04) |
| `views/404.ejs` | Novo | Não encontrado | Texto fixo "Página não encontrada"; nunca recebe dados do evento |

**Banco:**

| Migração | Tabelas | Operação | Notas |
|---|---|---|---|
| `src/migrations/002_events_tickets.sql` | `events`, `tickets` | CREATE | `tickets` nasce vazia; F03 adiciona colunas do gateway em `003_gateway.sql` |

## 5. Contratos HTTP

Todas as rotas abaixo exigem sessão de organizador (`requireOrganizer`, F01): sem sessão → `302 Location: /entrar`; participante → `403` sem conteúdo da área. Corpos de POST em `application/x-www-form-urlencoded`. Respostas em HTML.

**Campos do formulário de evento (criar e editar):**

| Campo | Tipo | Obrigatório | Validação | Mensagem de erro |
|---|---|---|---|---|
| `name` | texto | Sim | trim, 1 a 200 caracteres | `Informe o nome do evento` |
| `startsAt` | `AAAA-MM-DDTHH:MM` | Sim | formato válido; interpretado em `-03:00`; estritamente depois de agora | vazio/inválido: `Informe a data e hora de início`; passado: `A data de início precisa estar no futuro` |
| `venue` | texto | Sim | trim, 1 a 200 caracteres | `Informe o local` |
| `capacity` | texto | Sim | `^\d+$` e ≥ 1 | `A lotação deve ser um número inteiro maior ou igual a 1` |
| `price` | texto | Sim | `^\d+([.,]\d{1,2})?$` e > 0 (em centavos) | `O preço deve ser maior que zero` |

Regra adicional da edição: `capacity` < vagas ocupadas → `A lotação não pode ser menor que as vagas ocupadas (N)`, com N = ocupadas no momento, sob lock.

**`GET /organizador`** → 200, lista só os eventos de `organizer_id = sessão`, ordenados por `starts_at`.

**`GET /organizador/eventos/novo`** → 200, formulário vazio.

**`POST /organizador/eventos/novo`**

Exemplo de corpo:
```
name=Jazz+no+Por%C3%A3o&startsAt=2027-01-15T21%3A00&venue=Por%C3%A3o&capacity=2&price=100%2C00
```

| Resultado | Status | Corpo / cabeçalho |
|---|---|---|
| Válido | 302 | `Location: /organizador/eventos/evt_k3m9x2q7ab`; linha em `events` com `status='draft'`, `price_cents=10000`, `organizer_id` da sessão |
| Inválido | 422 | Formulário re-renderizado com valores enviados e mensagens; nada gravado |

**`GET /organizador/eventos/:id`** (`loadOwnedEvent`)

| Resultado | Status | Corpo |
|---|---|---|
| Evento do organizador | 200 | Página de gestão (dados, edição, "Publicar" se rascunho, encaixes) |
| Inexistente ou de outro organizador | 404 | `views/404.ejs` ("Página não encontrada"), sem nome, local, números ou ingressos |

**`POST /organizador/eventos/:id/editar`** (`loadOwnedEvent`, mesmos campos do formulário)

| Resultado | Status | Corpo / efeito |
|---|---|---|
| Válido | 302 | `Location: /organizador/eventos/:id`; colunas e `updated_at` atualizadas |
| Campo inválido ou data passada | 422 | Página de gestão re-renderizada com as mensagens; nada gravado |
| Lotação < ocupadas | 422 | Página de gestão com `A lotação não pode ser menor que as vagas ocupadas (N)`; nada gravado |
| Inexistente ou de outro organizador | 404 | `views/404.ejs`; evento inalterado |

**`POST /organizador/eventos/:id/publicar`** (`loadOwnedEvent`)

| Resultado | Status | Efeito |
|---|---|---|
| Rascunho | 302 | `Location: /organizador/eventos/:id`; `status='published'` |
| Já publicado | 302 | Mesmo destino; sem mudança |
| Inexistente ou de outro organizador | 404 | `views/404.ejs`; evento inalterado |

**`GET /`** (vitrine, sem login) → 200. Para cada evento com `status='published'`, ordenado por `starts_at`:
```html
<article class="event" data-event-id="evt_k3m9x2q7ab">
  <h2>Jazz no Porão</h2>
  <p>15/01/2027 21:00 · Porão</p>
  <p>R$ 100,00</p>
  <!-- F04 encaixa aqui o formulário de compra ou "Ingressos esgotados" -->
</article>
```

**Interface de serviço consumida por outras features (`src/events/seats.js`, `src/events/repository.js`):**

| Função | Retorno | Consumidores |
|---|---|---|
| `getSeats(client, eventId)` | `{ capacity: 5, occupied: 2, available: 3 }`; evento cancelado → `available: 0` | F03 (compra, sob lock), F07 |
| `listOnSaleEvents(client)` | `[{ id, name, startsAt: Date, venue, priceCents, available }]` | F03 (`GET /api/partner/events`), F04 |
| `findEventForUpdate(client, eventId)` | linha do evento travada (`FOR UPDATE`) ou `null` | F03, F05 |
| `loadOwnedEvent` | middleware; `res.locals.event` | F05, F06, F07 |

### Tratamento de erros

| Situação | Resposta |
|---|---|
| Data de início no passado (criar ou editar) | 422, `A data de início precisa estar no futuro`, nada gravado |
| Lotação < 1 ou não inteira, preço ≤ 0, nome ou local vazio | 422, mensagem no campo, nada gravado |
| Lotação menor que as vagas ocupadas | 422, `A lotação não pode ser menor que as vagas ocupadas (N)`, lotação inalterada |
| Evento de outro organizador ou inexistente (GET ou POST) | 404 sem dados do evento, evento inalterado |
| Visitante em `/organizador*` | 302 `/entrar` (F01) |
| Participante em `/organizador*` | 403 sem conteúdo da área (F01) |

## 6. Modelo de dados

**Tabela: `events`**

| Coluna | Tipo | Nulo | Default | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | — (aplicação: `evt_` + 10 `[a-z0-9]`) | PK |
| `organizer_id` | `text` | Não | — | FK `users(id)`, dono |
| `name` | `text` | Não | — | Nome |
| `venue` | `text` | Não | — | Local |
| `starts_at` | `timestamptz` | Não | — | Data e hora de início |
| `capacity` | `integer` | Não | — | Lotação, ≥ 1 |
| `price_cents` | `integer` | Não | — | Preço vigente em centavos, > 0 |
| `status` | `text` | Não | `'draft'` | `draft`, `published`, `cancelled` |
| `created_at` | `timestamptz` | Não | `now()` | — |
| `updated_at` | `timestamptz` | Não | `now()` | Atualizado em edição/publicação/cancelamento |

**Tabela: `tickets`** (criada vazia; preenchida por F03)

| Coluna | Tipo | Nulo | Default | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | — (aplicação: `tkt_` + aleatório, F03) | PK |
| `event_id` | `text` | Não | — | FK `events(id)` |
| `code` | `text` | Não | — | Código único de check-in |
| `status` | `text` | Não | — | `pending`, `confirmed`, `declined`, `cancelled`, `refunded` |
| `price_cents` | `integer` | Não | — | Preço pago (vigente na compra) |
| `buyer_email` | `text` | Não | — | E-mail do comprador |
| `user_id` | `text` | Sim | `NULL` | FK `users(id)`; nulo em compras da API |
| `channel` | `text` | Não | — | `storefront`, `partner` |
| `checked_in` | `boolean` | Não | `false` | Marca de check-in |
| `created_at` | `timestamptz` | Não | `now()` | — |

**Índices:**

| Nome | Colunas | Tipo | Propósito |
|---|---|---|---|
| `ix_events_organizer` | `events(organizer_id, starts_at)` | btree | Lista do organizador |
| `ix_events_status` | `events(status, starts_at)` | btree | Vitrine e listagem de parceiros |
| `ix_tickets_event_status` | `tickets(event_id, status)` | btree | Contagem de vagas, painel, cancelamento |
| `tickets_code_key` | `tickets(code)` | unique | Unicidade do código (R09) |

**Restrições:**

| Nome | Tipo | Definição |
|---|---|---|
| `events_capacity_check` | CHECK | `capacity >= 1` |
| `events_price_check` | CHECK | `price_cents > 0` |
| `events_status_check` | CHECK | `status IN ('draft','published','cancelled')` |
| `tickets_status_check` | CHECK | `status IN ('pending','confirmed','declined','cancelled','refunded')` |
| `tickets_channel_check` | CHECK | `channel IN ('storefront','partner')` |
| `tickets_price_check` | CHECK | `price_cents > 0` |

**Migração (`src/migrations/002_events_tickets.sql`):**
```sql
CREATE TABLE events (
  id           TEXT PRIMARY KEY,
  organizer_id TEXT NOT NULL REFERENCES users(id),
  name         TEXT NOT NULL,
  venue        TEXT NOT NULL,
  starts_at    TIMESTAMPTZ NOT NULL,
  capacity     INTEGER NOT NULL CHECK (capacity >= 1),
  price_cents  INTEGER NOT NULL CHECK (price_cents > 0),
  status       TEXT NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft','published','cancelled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_events_organizer ON events(organizer_id, starts_at);
CREATE INDEX ix_events_status ON events(status, starts_at);

CREATE TABLE tickets (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id),
  code        TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL
              CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  buyer_email TEXT NOT NULL,
  user_id     TEXT REFERENCES users(id),
  channel     TEXT NOT NULL CHECK (channel IN ('storefront','partner')),
  checked_in  BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_tickets_event_status ON tickets(event_id, status);
```

**Consulta de vagas (`getSeats`):**
```sql
SELECT e.capacity, e.status,
       count(t.*) FILTER (WHERE t.status IN ('pending','confirmed'))::int AS occupied
FROM events e LEFT JOIN tickets t ON t.event_id = e.id
WHERE e.id = $1
GROUP BY e.id;
-- available = status = 'cancelled' ? 0 : capacity - occupied
```

## 7. Estratégia de testes

Testes com `node:test` e `supertest` sobre `src/app.js`, banco real do `compose.test.yaml`, reset entre testes e fixtures por SQL em `test/helpers.js` (contas de organizador A/B e participante; eventos e ingressos inseridos direto nas tabelas). Sessão obtida por login em `/entrar` com o agente do supertest.

| Arquivo | Tipo | Alvo | Meta |
|---|---|---|---|
| `test/f02-seats.test.js` | Integração (banco) | `getSeats`, `listOnSaleEvents` | todos os ramos de R05 |
| `test/f02-events.test.js` | Integração (HTTP + banco) | rotas de organizador, vitrine, isolamento | todos os ramos da Seção 5 |
| `test/f02-validation.test.js` | Unitário | `validation.js`, `format.js` | todas as mensagens |

**`test/f02-seats.test.js`:**

| Teste | Descrição | Asserções |
|---|---|---|
| `F02 vagas: lotação 5 com pending, confirmed, declined e refunded → ocupadas 2, disponíveis 3` | 4 ingressos inseridos por SQL | `occupied=2`, `available=3` |
| `F02 vagas: evento cancelado → disponíveis 0` | mesmo evento com `status='cancelled'` | `available=0` |
| `F02 vagas: listOnSaleEvents traz só publicados` | eventos draft, published e cancelled | só o publicado, com `available` correto |

**`test/f02-events.test.js`:**

| Teste | Descrição | Asserções |
|---|---|---|
| `F02 criar: evento válido nasce rascunho` | POST novo como A | 302 para `/organizador/eventos/evt_*`; linha `draft`, `price_cents=10000`, dono A |
| `F02 criar: data passada rejeitada` | POST com ontem | 422; mensagem; nenhuma linha |
| `F02 criar: campos inválidos rejeitados` | lotação 0, 1.5; preço 0, -10; nome e local vazios | 422 em cada; nenhuma linha |
| `F02 editar: data passada rejeitada` | POST editar com ontem | 422; `starts_at` inalterado |
| `F02 editar: campos inválidos rejeitados` | mesmas variantes | 422; linha inalterada |
| `F02 lotação: 2 ocupadas rejeita lotação 1 e aceita 2 e 3` | ingressos por SQL | 422 com `(2)` e lotação inalterada; depois 302 com 2; depois 302 com 3 |
| `F02 lotação: edição e compra concorrentes não deixam lotação abaixo das ocupadas` | edição para 1 em paralelo com INSERT sob o mesmo lock | estado final `capacity >= occupied` |
| `F02 preço: edição de 100,00 para 150,00 aparece na gestão` | POST editar | 302; página mostra `R$ 150,00` |
| `F02 publicar: rascunho fica fora da vitrine e publicado aparece` | GET / antes e depois de publicar | nome ausente, depois presente com data, local e preço |
| `F02 gestão: endereço próprio por evento` | dois eventos de A | cada URL mostra o próprio nome |
| `F02 isolamento: B não vê nem opera eventos de A` | lista, GET, POST editar, POST publicar como B | lista sem nome; 404 sem nome; evento inalterado |
| `F02 isolamento: participante 403 e visitante redirecionado` | GET gestão | 403 sem nome; 302 `/entrar` |

**`test/f02-validation.test.js`:** `formatCents` (`10000 → R$ 100,00`, `123456 → R$ 1.234,56`), `parsePrice` (`100,00`, `100.5`, `100` válidos; `0`, `-10`, `1,234` inválidos), `parseStartsAt` (formato, `-03:00`, passado), `capacity` (`0`, `1.5`, `abc` inválidos).

## Premissas (Assumptions)

Decisões tomadas sem entrevista, pelo mais simples, para revisão:

- **A1.** POST de criação em `/organizador/eventos/novo` (mesma URL do formulário). Nomes dos campos: `name`, `startsAt`, `venue`, `capacity`, `price`.
- **A2.** Mensagens de campo não fixadas pelo PRD: `Informe o nome do evento`, `Informe o local`, `Informe a data e hora de início`, `A lotação deve ser um número inteiro maior ou igual a 1`, `O preço deve ser maior que zero`. As fixadas pelo PRD são usadas literalmente.
- **A3.** Preço aceita vírgula ou ponto com até 2 casas; data via `datetime-local` em `America/Sao_Paulo` com deslocamento fixo `-03:00` (coerente com o `startsAt` `-03:00` do esqueleto).
- **A4.** A edição sempre revalida a data no futuro, mesmo se a data não mudou (R01 "ao editar").
- **A5.** Publicar evento já publicado é idempotente (302 sem mudança). Edição e publicação de evento cancelado são tratadas pela guarda que F05 adiciona às rotas de F02; F02 não implementa cancelamento.
- **A6.** Evento inexistente e evento de outro organizador respondem igual (404 com `views/404.ejs`, sem dados). `views/404.ejs` é criado por F02 se F01 não o tiver criado.
- **A7.** A vitrine lista todos os eventos `published`, sem filtrar data passada (R02 só exige publicado e não cancelado). Ordenação por `starts_at` crescente, na vitrine e na lista do organizador.
- **A8.** A vitrine calcula `available` por evento e o passa ao cartão, sem exibir; F04 usa o valor para `Ingressos esgotados`.
- **A9.** Ids gerados na aplicação com `node:crypto` (`evt_` + 10 caracteres `[a-z0-9]`).
- **A10.** Fixtures de teste e do contrato com ingressos são inseridas por SQL direto na tabela `tickets` (dona: F02), porque o serviço de compra (F03) está fora do fecho de dependências de F02 (Preparation Pattern).
- **A11.** Convenções de teste (greenfield): fixtures por SQL em `test/helpers.js`, sem arquivos de fixture; sem mocks externos; configuração só por variáveis do compose.
- **A12.** Superfícies do contrato: HTTP (rotas EJS exercitadas por `curl` com cookie jar), UI (navegador), CLI (`./scripts/gates.sh`) e E2E (critérios cross-feature X-F02-F01-*). Único quality gate: `./scripts/gates.sh`.
- **A13.** F02 substitui o placeholder de `/organizador` deixado por F01, se houver.

## Rastreabilidade PRD → spec

| Bloco do PRD | Destino nesta spec |
|---|---|
| Consome (F01) | Seção 1 (contratos de entrada), Seção 5 (`requireOrganizer`) |
| Provê | Seção 1 (contratos de saída), Seção 5 (interface de serviço), Seção 6 |
| Capacidades | Seções 1, 3, 5 e 6 |
| Experiência | Seção 4 (views) e Seção 5 |
| Tratamento de erros | Seção 5 (tabela de erros) |
