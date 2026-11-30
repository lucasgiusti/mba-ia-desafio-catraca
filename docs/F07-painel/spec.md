# Spec: Painel

Complexidade: **simple** (1 módulo novo, 1 partial, nenhuma rota nova, nenhuma migração).

## 1. Visão técnica

**O quê.** Um painel com 6 números na página de gestão do evento (`/organizador/eventos/:id`): Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados (R12). Os números saem de uma única leitura agregada sobre `tickets` do evento mais o cálculo de vagas de F02 (`getSeats`), sem distinguir o canal de venda (vitrine ou API).

**Por quê.** Na primeira tentativa o painel somava estorno como receita. A regra técnica que impede isso: a Receita soma `tickets.price_cents` (preço gravado na compra, por F03) só dos ingressos `confirmed`; `refunded`, `cancelled`, `declined` e `pending` nunca entram na receita. Vagas disponíveis não é recalculada aqui: reaproveita `getSeats`, que já devolve zero para evento cancelado (R05).

**Escopo.**

**Incluído:**
- Serviço de leitura do painel (`getDashboard`) com as 6 grandezas, contando ingressos dos dois canais.
- Formatação da Receita em reais no formato `R$ 350,00`.
- Middleware que anexa o painel à página de gestão, depois da verificação de dono de F02 (`loadOwnedEvent`), para que evento de outro organizador continue 404 sem nenhum número (R13).
- Partial `views/organizer/_dashboard.ejs` incluído em `views/organizer/manage.ejs`, exibido em qualquer estado do evento (rascunho, publicado, cancelado).
- Testes automatizados de F07 nos gates.

**Contratos de entrada (Consome):**
- F02: `events.capacity`, `events.status`, `getSeats(client, eventId)`, página de gestão e `loadOwnedEvent`.
- F03: ingressos vendidos pela API (`tickets.status`, `tickets.price_cents`, `tickets.checked_in`, `channel='partner'`).
- F04: ingressos vendidos pela vitrine (mesmas colunas, `channel='storefront'`).
- F05: `events.status='cancelled'` e ingressos `refunded`.

**Contratos de saída (Provê):** nenhum consumidor downstream; o painel é a última feature do grafo.

**Fora (nesta feature):** check-in (F06, mesma wave, outra branch), atualização em tempo real, filtros por canal, histórico.

## 2. Impacto na arquitetura

| Componente | Caminho | Papel |
|---|---|---|
| Serviço do painel | `src/dashboard/dashboard.js` | leitura agregada + `getSeats` num mesmo snapshot |
| Formatação | `src/dashboard/format.js` | centavos → `R$ 1.234,56` |
| Middleware | `src/dashboard/middleware.js` | `attachDashboard`: põe `res.locals.dashboard` |
| Partial | `views/organizer/_dashboard.ejs` | 6 rótulos e valores |
| Página de gestão (F02) | `views/organizer/manage.ejs` | ganha 1 linha de include |
| Rotas do organizador (F02) | `src/events/routes.js` (arquivo de rotas da página de gestão de F02) | `attachDashboard` entra na cadeia do `GET /organizador/eventos/:id`, depois de `loadOwnedEvent` |

```mermaid
graph TD
    O[Organizador] --> R["GET /organizador/eventos/:id"]
    R --> M1["requireOrganizer (F01)"]
    M1 --> M2["loadOwnedEvent (F02)"]
    M2 -->|"outro dono ou inexistente"| N["404 sem dados"]
    M2 --> M3["attachDashboard (F07)"]
    M3 --> S["getDashboard"]
    S --> T[("tickets do evento")]
    S --> G["getSeats (F02)"]
    G --> E[("events")]
    M3 --> V["manage.ejs + _dashboard.ejs"]
```

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off |
|---|---|---|---|
| Origem dos números | Uma consulta agregada com `count(*) FILTER (...)` e `sum(price_cents) FILTER (...)` sobre `tickets` do evento, sem filtro de canal | Contadores mantidos em `events` | Custo de agregação por carga de página (eventos pequenos, desprezível) em troca de nunca divergir do estado dos ingressos |
| Vagas disponíveis | Reusa `getSeats(client, eventId)` de F02 | Recalcular no SQL do painel | Uma consulta a mais, mas uma única definição de R05 no projeto |
| Consistência entre os números | `getDashboard` roda as duas leituras numa transação `REPEATABLE READ` (mesmo snapshot) | Duas leituras soltas | Uma transação curta de leitura; evita painel com Pendentes e Vagas de instantes diferentes |
| Formato da Receita | Formatação manual: `R$` + espaço comum + reais com `.` de milhar + `,` + 2 dígitos de centavos | `Intl.NumberFormat('pt-BR', {currency:'BRL'})` | Intl emite espaço não separável (U+00A0), que quebra comparação textual exata com `R$ 350,00`; a formatação manual é trivial |
| Encaixe na página de gestão | Middleware `attachDashboard` + partial incluído por 1 linha | Calcular dentro do handler de F02 | Toca o mínimo dos arquivos de F02, reduzindo conflito com F06 (mesma wave, mesmos arquivos de encaixe) |
| Prova de Check-ins no contrato | Preparation Pattern: `checked_in=true` gravado por SQL no ingresso | Fazer check-in pela interface | F06 não está no fecho de dependências de F07 (F02, F03, F04, F05); a contagem é de F07, o mecanismo de marcação é de F06 |

## 4. Componentes

**Backend:**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/dashboard/dashboard.js` | Novo | Serviço do painel | `getDashboard(pool, eventId)` → `{ confirmed, pending, checkins, availableSeats, revenueCents, refunded }`; abre transação `REPEATABLE READ`, roda a agregação e `getSeats`, sempre libera o cliente |
| `src/dashboard/format.js` | Novo | Formatação monetária | `formatBRL(cents)`: `0` → `R$ 0,00`, `35000` → `R$ 350,00`, `125000` → `R$ 1.250,00` |
| `src/dashboard/middleware.js` | Novo | Encaixe na rota | `attachDashboard(req, res, next)`: lê o evento já carregado por `loadOwnedEvent` (`res.locals.event`), chama `getDashboard`, grava `res.locals.dashboard` já com `revenue` formatada; erros vão para `next(err)` |
| `src/events/routes.js` | Modificado (F02) | Página de gestão | incluir `attachDashboard` depois de `loadOwnedEvent` no `GET /organizador/eventos/:id` e nas re-renderizações da página de gestão após POST com erro (edição, publicação), para o painel não sumir quando a página volta com mensagem |

**Frontend (EJS):**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `views/organizer/_dashboard.ejs` | Novo | Painel | `<section id="painel">` com título "Painel" e uma lista `<dl>` de 6 pares rótulo/valor, na ordem Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados; cada `<dd>` tem `data-painel` (`confirmados`, `pendentes`, `checkins`, `vagas`, `receita`, `estornados`) |
| `views/organizer/manage.ejs` | Modificado (F02) | Página de gestão | 1 linha: `include('_dashboard')` quando `dashboard` existir |

**Banco:** nenhuma migração. F07 só lê `events` e `tickets` (criadas por F02/F03).

## 5. Contrato da página (sem endpoint novo)

F07 não cria rota nem JSON. O contrato observável é o fragmento HTML dentro da resposta `200` de `GET /organizador/eventos/:id` (sessão do organizador dono):

| Rótulo exibido | `data-painel` | Valor | Definição |
|---|---|---|---|
| Confirmados | `confirmados` | inteiro | `status='confirmed'` (com ou sem check-in) |
| Pendentes | `pendentes` | inteiro | `status='pending'` |
| Check-ins | `checkins` | inteiro | `status='confirmed' AND checked_in` |
| Vagas disponíveis | `vagas` | inteiro | `getSeats(...).available` (0 se cancelado) |
| Receita | `receita` | `R$ N,NN` | `sum(price_cents) WHERE status='confirmed'`, formatada |
| Estornados | `estornados` | inteiro | `status='refunded'` |

Exemplo do fragmento (evento após o passo 9 do fluxo):

```html
<section id="painel">
  <h2>Painel</h2>
  <dl>
    <dt>Confirmados</dt><dd data-painel="confirmados">3</dd>
    <dt>Pendentes</dt><dd data-painel="pendentes">0</dd>
    <dt>Check-ins</dt><dd data-painel="checkins">0</dd>
    <dt>Vagas disponíveis</dt><dd data-painel="vagas">0</dd>
    <dt>Receita</dt><dd data-painel="receita">R$ 350,00</dd>
    <dt>Estornados</dt><dd data-painel="estornados">0</dd>
  </dl>
</section>
```

Erros: evento inexistente ou de outro organizador → `404` de `loadOwnedEvent` (F02), sem o fragmento; visitante → `302 /entrar`; participante → `403` (F01). Falha de banco → `500` padrão da aplicação, sem painel parcial.

## 6. Modelo de dados

Sem tabela nova. Colunas lidas: `events.id`, `events.capacity`, `events.status`; `tickets.event_id`, `tickets.status`, `tickets.price_cents`, `tickets.checked_in`. O índice `(event_id, status)` de F02 atende a agregação.

Forma da agregação (dentro da transação `REPEATABLE READ`, seguida de `getSeats` na mesma transação):

```sql
SELECT
  count(*) FILTER (WHERE status = 'confirmed')                AS confirmed,
  count(*) FILTER (WHERE status = 'pending')                  AS pending,
  count(*) FILTER (WHERE status = 'confirmed' AND checked_in) AS checkins,
  count(*) FILTER (WHERE status = 'refunded')                 AS refunded,
  coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0) AS revenue_cents
FROM tickets
WHERE event_id = $1;
```

`count`/`sum` voltam como string do `pg` para `bigint`; o serviço converte para `Number`.

## 7. Estratégia de testes

Banco real do `compose.test.yaml`, fixtures inseridas por SQL com `test/helpers.js` (reset entre testes), `GATEWAY_DELAY_SCALE` reduzido quando a compra real é usada.

| Arquivo | Tipo | Alvo | Meta |
|---|---|---|---|
| `test/f07-painel.test.js` | Integração (banco real) + HTTP (supertest sobre `src/app.js`) | `getDashboard`, `formatBRL`, página de gestão | todos os ramos do painel |

| Função de teste (nome do `test()`) | Descrição | Asserções |
|---|---|---|
| `painel conta confirmados, pendentes, check-ins, receita e estornados (F07-AC03)` | evento com 2 `confirmed` (10000 com check-in, 15000), 1 `pending`, 1 `declined`, 1 `refunded`, 1 `cancelled` | confirmed 2, pending 1, checkins 1, revenueCents 25000 (`R$ 250,00`), refunded 1 |
| `painel de evento sem compras` | lotação 5, nenhum ingresso | 0, 0, 0, vagas 5, `R$ 0,00`, 0 |
| `painel de evento cancelado tem vagas zero e receita sem estorno` | cancelado, 1 `refunded` de 5000, 1 `cancelled` | vagas 0, receita `R$ 0,00`, estornados 1 |
| `painel soma vitrine e API igualmente` | 1 `confirmed` `channel='storefront'` 2000 e 1 `partner` 2000, lotação 5 | confirmados 2, vagas 3, receita `R$ 40,00` |
| `painel usa o preço gravado em cada ingresso` | 2 confirmados a 10000 e 1 a 15000 | receita `R$ 350,00` |
| `formatBRL formata centavos em reais` | 0, 5, 35000, 125000, 100000000 | `R$ 0,00`, `R$ 0,05`, `R$ 350,00`, `R$ 1.250,00`, `R$ 1.000.000,00` |
| `página de gestão exibe os 6 rótulos do painel` | GET como dono | 200, contém os 6 rótulos e `data-painel` |
| `página de gestão de evento de outro organizador não exibe painel` | GET como B no evento de A | 404, nenhum rótulo do painel no corpo |

## Assumptions

- **Preparation Pattern para Check-ins (decisão registrada).** F06 roda na mesma wave em outra branch e não está no fecho de dependências de F07 (F02, F03, F04, F05). A contagem de Check-ins é comportamento de F07; a marcação é de F06. No contrato, o estado "ingresso confirmado com check-in" é preparado por SQL (`tickets.checked_in=true`), mecanismo já previsto no modelo de dados de F02. Nenhum arquivo de F06 (`src/checkin/`, `views/organizer/_checkin.ejs`) é tocado por F07.
- **Convivência com F06 na página de gestão.** F07 só acrescenta 1 include em `manage.ejs` e 1 middleware na cadeia da rota de gestão; conflitos de merge com F06 nesses pontos são resolvidos mantendo as duas inclusões.
- **Arquivo de rotas de F02.** O nome `src/events/routes.js` é o assumido para as rotas da página de gestão; se a spec de F02 fixar outro nome, vale o de F02 (a modificação é a mesma).
- **`res.locals.event`.** Assume-se que `loadOwnedEvent` (F02) deixa o evento em `res.locals.event`; se usar outro nome, `attachDashboard` lê esse.
- **Painel em todos os estados.** O painel aparece em rascunho, publicado e cancelado (o PRD não restringe; em rascunho os números são zero e Vagas = lotação).
- **Formato da Receita.** Espaço comum (U+0020) entre `R$` e o valor, `.` como separador de milhar e `,` decimal; mantém comparação textual exata com o PRD.
- **Marcação HTML estável.** `data-painel` em cada valor para verificação textual/automatizada; não é requisito do PRD, é escolha de testabilidade.
- **Sem migração.** Nenhuma coluna ou índice novo; o índice `(event_id, status)` de F02 basta.
- **Superfícies do contrato.** UI (página de gestão), CLI (gates, para critério que o PRD exige "teste automatizado nos gates") e E2E (critérios cross-feature que atravessam API de parceiros, vitrine, edição, cancelamento e painel). Sem `## HTTP API`: F07 não expõe endpoint; sem `## Service`: não há consumidor downstream.
- **Quality gate.** Único gate: `./scripts/gates.sh` (definido no esqueleto técnico).
- **Convenções de dados de teste.** Fixtures por SQL via `test/helpers.js` nos testes; no contrato, estado de banco declarado de forma declarativa e preparável pela área do organizador, pela API de parceiros ou por SQL via `docker compose exec -T db psql -U catraca -d catraca`. Não há arquivos estáticos de fixture.
- **Ingresso pendente inserido por SQL.** Fica com `gateway_resolve_at` nulo, para o worker de F03 (`gateway_resolve_at <= now()`) nunca resolvê-lo durante a verificação.
