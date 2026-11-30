# Spec: Vendas, gateway e API de parceiros

Complexidade: **medium** (3 endpoints, serviço de compra concorrente, worker assíncrono, 1 migração).

## 1. Visão técnica

**O quê.** O núcleo de vendas da Catraca: o serviço `purchaseTicket` (usado pela API de parceiros agora e pela vitrine em F04), o gateway de pagamento simulado com resposta assíncrona por final de cartão, o worker que aplica a resposta do gateway aos ingressos ainda pendentes e a API de parceiros com contrato fixo (`GET /api/partner/events`, `POST /api/partner/events/{eventId}/purchases`, `GET /api/partner/tickets/{ticketId}`), autenticada por `X-Api-Key`.

**Por quê.** É aqui que R07 (lotação nunca estoura, nem sob compras simultâneas) e R08 (resposta do gateway muda o status só de ingresso pendente) são garantidas. A compra precisa responder sem esperar o gateway (R06), então a resposta do gateway é decidida na criação do ingresso, gravada no banco com o instante de efetivação e aplicada por um worker que sobrevive a restart. A guarda `WHERE status='pending'` desse worker é o ponto de encaixe que F05 usa para que respostas tardias não alterem ingressos cancelados ou estornados.

**Escopo.**

**Incluído:**
- Consome de F02 (contrato de entrada): evento (`events`: id, organizer_id, capacity, price_cents, status, starts_at, name), função `getSeats(client, eventId)` de `src/events/seats.js` (R05) e tabela `tickets` criada vazia por F02.
- Provê (contrato de saída):
  - `purchaseTicket({eventId, buyerEmail, cardNumber, userId, channel})` em `src/sales/purchase.js`, com erros tipados `invalid_card`, `event_not_available`, `sold_out` (consumido por F04);
  - ingressos com id `tkt_...`, código de 8 caracteres, status, preço pago, canal e `checked_in`, consultáveis por `GET /api/partner/tickets/{ticketId}` (consumido por F04, F05, F06, F07);
  - atualização de status pelo gateway restrita a ingresso `pending` (consumido por F05).
- Migração `003_gateway.sql` (colunas do gateway em `tickets`).
- Gateway simulado (`src/sales/gateway.js`) e worker (`src/sales/gateway-worker.js`) iniciado por `src/server.js`.
- API de parceiros (`src/partner-api/`) com middleware de chave, validação de corpo na ordem do brief e respostas JSON exatamente no contrato.
- Testes automatizados nos gates, inclusive a rajada de compras simultâneas repetida em vários eventos.

**Excluído:** formulário de compra e "Meus ingressos" (F04), cancelamento e transição `confirmed→refunded`/`pending→cancelled` (F05), check-in e escrita de `checked_in` (F06), painel (F07), criação/edição/publicação de eventos (F02).

## 2. Impacto na arquitetura

Componentes afetados:
- Novos: `src/sales/gateway.js`, `src/sales/purchase.js`, `src/sales/errors.js`, `src/sales/tickets.js`, `src/sales/gateway-worker.js`, `src/partner-api/auth.js`, `src/partner-api/router.js`, `src/partner-api/serializers.js`, `src/migrations/003_gateway.sql`.
- Modificados: `src/app.js` (monta `/api/partner`), `src/server.js` (inicia e para o worker), `AGENTS.md` (nota sobre R07 e `GATEWAY_DELAY_SCALE`).
- Lidos sem alteração: `src/config.js` (`PARTNER_API_KEY`, `GATEWAY_DELAY_SCALE`), `src/db.js` (pool e helper de transação), `src/events/seats.js`.

```mermaid
graph TD
    P["Parceiro (curl)"] --> K["src/partner-api/auth.js (X-Api-Key)"]
    K --> R["src/partner-api/router.js"]
    V["Vitrine F04 (futuro)"] --> S
    R -->|"POST purchases"| S["src/sales/purchase.js purchaseTicket"]
    R -->|"GET events"| Q["src/events/seats.js getSeats"]
    R -->|"GET tickets"| T["src/sales/tickets.js"]
    S --> G["src/sales/gateway.js (puro)"]
    S -->|"BEGIN; SELECT events FOR UPDATE; getSeats; INSERT ticket; COMMIT"| DB[(PostgreSQL)]
    Q --> DB
    T --> DB
    W["src/sales/gateway-worker.js (500 ms)"] -->|"UPDATE tickets WHERE status=pending AND gateway_resolve_at <= now()"| DB
    SV["src/server.js"] --> W
```

## 3. Decisões técnicas

| Decisão | Abordagem escolhida | Alternativa considerada | Trade-off |
|---|---|---|---|
| Garantia de R07 sob concorrência | Transação com `SELECT ... FROM events WHERE id=$1 FOR UPDATE` como primeiro comando; depois `getSeats` e `INSERT` do ingresso no mesmo `client`; `COMMIT` libera o lock (esqueleto) | `SERIALIZABLE` com retry; coluna contador com `UPDATE ... WHERE occupied < capacity`; advisory lock | Compras do mesmo evento são serializadas (uma de cada vez por evento); aceitável para eventos pequenos e é o mesmo lock que F02 (lotação) e F05 (cancelamento) usam, então as três operações se excluem mutuamente sem lógica extra |
| Resposta assíncrona do gateway | Decidida na compra (`gateway_outcome`, `gateway_resolve_at`) e aplicada por worker de polling sobre o banco | Fila em memória / `setTimeout` por ingresso | Polling de 500 ms custa uma consulta indexada a cada meio segundo, mas o estado fica no banco e sobrevive a restart; nenhuma dependência nova |
| Instante de efetivação | `gateway_resolve_at = clock_timestamp() + atraso`, calculado no `INSERT` | `now()` (início da transação) | `now()` recuaria o instante pelo tempo de espera no lock; `clock_timestamp()` mede a partir da criação real do ingresso |
| Faixa de atraso efetiva | Sorteio uniforme em `[mín, máx − 0,5 s]` × `GATEWAY_DELAY_SCALE` (2–4,5 s; 30–39,5 s) | Sorteio em `[mín, máx]` | Com o polling de 500 ms, a transição observável fica dentro de `[mín, máx]` do brief; a cauda de 0,5 s da faixa nunca é sorteada |
| Código único (R09) | 8 caracteres `[A-Z0-9]` com `node:crypto.randomInt`; `INSERT ... ON CONFLICT (code) DO NOTHING RETURNING id`, até 5 tentativas na mesma transação | Capturar erro 23505 e repetir | `ON CONFLICT DO NOTHING` não aborta a transação, então o retry não perde o lock nem precisa de savepoint |
| Ordem 401 → 422 → 404 → 409 | Middleware de chave antes do parser JSON; validação do corpo antes de abrir a transação; 404 e 409 dentro dela | Validar tudo dentro da transação | Corpo inválido nunca toma lock nem consulta o evento, o que já implementa "corpo inválido para evento inexistente → 422" |

**Como R07 é garantida (detalhe).** O banco roda em `READ COMMITTED` (padrão do PostgreSQL). Duas compras do mesmo evento chegam ao mesmo tempo: a primeira obtém o lock da linha do evento com `FOR UPDATE`; a segunda fica bloqueada nesse mesmo `SELECT` até a primeira fazer `COMMIT`. Ao ser liberada, a segunda executa a contagem de vagas (`getSeats`) como um novo comando, e em `READ COMMITTED` cada comando tira um snapshot novo, então ele enxerga o ingresso que a primeira acabou de gravar. Com 30 compras simultâneas em lotação 5, as cinco primeiras a obter o lock encontram vaga e inserem; as 25 seguintes encontram `available <= 0` e recebem `sold_out` sem inserir nada. Sem o lock, as 30 contagens poderiam ler "0 ocupadas" ao mesmo tempo e todas inseririam: é exatamente o caso dos 112 ingressos para 100 lugares. Pontos que mantêm a garantia:
- o `FOR UPDATE` é o primeiro comando da transação, antes de qualquer leitura de vagas;
- `getSeats` recebe o mesmo `client` da transação (nunca o pool);
- o worker só diminui a ocupação (`pending → declined`) ou a mantém (`pending → confirmed`), então roda sem o lock sem risco para R07;
- cada transação trava uma única linha de `events`, então não há deadlock; o pool (`pg.Pool`, máx. 10 conexões por padrão) enfileira as conexões excedentes, o que só atrasa, sem afetar a correção.

**Como R07 é provada.** (1) Nos gates, `test/f03-concurrency.test.js` sobe o app numa porta efêmera e, em 10 rodadas, cada uma num evento novo publicado de lotação 5, dispara 30 `POST /api/partner/events/{id}/purchases` simultâneos (`Promise.all`); cada rodada exige exatamente 5 respostas `202`, 25 `409 sold_out`, 5 linhas em `tickets` e `getSeats().available = 0`. Uma rodada isolada não prova nada; repetir em eventos novos é o que torna a falha (se existir) visível. (2) No contrato, os itens `E2E-BURST-01` e `E2E-BURST-02` rodam literalmente o comando do passo 15 do Fluxo do avaliador (`seq 30 | xargs -P 30 ... curl ...`) contra o produto no ar, em dois eventos novos (E4 e E5), e conferem a saída `5 202` / `25 409`, 5 ingressos no banco e `availableSeats` 0.

## 4. Visão dos componentes

**Backend:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/sales/gateway.js` | Novo | Gateway simulado (função pura) | `decide(cardNumber, {scale, random})` → `{outcome: 'approved'|'declined', delayMs}` pela tabela de finais; aplica a faixa efetiva e o `GATEWAY_DELAY_SCALE` |
| `src/sales/errors.js` | Novo | Erro tipado de compra | `PurchaseError` com `code` em `invalid_card`, `event_not_available`, `sold_out` |
| `src/sales/purchase.js` | Novo | Serviço de compra (provido a F04) | `purchaseTicket({eventId, buyerEmail, cardNumber, userId, channel})`: valida cartão; transação com lock do evento; verifica estado e vagas; gera código e id; grava preço vigente e decisão do gateway; retorna `{ticketId, code, status:'pending'}` |
| `src/sales/tickets.js` | Novo | Leitura de ingresso | `findTicketById(db, ticketId)` → `{id, code, eventId, status, checkedIn}` ou `null` |
| `src/sales/gateway-worker.js` | Novo | Aplicação assíncrona da resposta | `resolveDueTickets(db)` (um `UPDATE` com guarda `status='pending'`, retorna quantidade); `startGatewayWorker({db, intervalMs=500})` → função `stop`; não sobrepõe execuções |
| `src/partner-api/auth.js` | Novo | Autenticação do parceiro | `requirePartnerKey`: compara `X-Api-Key` com `config.PARTNER_API_KEY` (`crypto.timingSafeEqual` sobre buffers de mesmo tamanho); falha → `401 {"error":"unauthorized"}` |
| `src/partner-api/serializers.js` | Novo | Formato fixo do contrato | `toPartnerEvent`, `toPartnerTicket`, `toIsoSaoPaulo(date)` (`YYYY-MM-DDTHH:mm:ss-03:00`) |
| `src/partner-api/router.js` | Novo | Rotas `/api/partner/*` | Ordem: chave → `express.json()` → handler; erro de parse JSON → `422 invalid_request`; validação de corpo; mapeia `PurchaseError` para 404/409 |
| `src/app.js` | Modificado | Montagem | `app.use('/api/partner', partnerRouter)` antes das rotas de página |
| `src/server.js` | Modificado | Ciclo de vida | Após migrar e semear, inicia o worker; em `SIGTERM`/`SIGINT` para o worker antes de fechar o pool |
| `AGENTS.md` | Modificado | Porta de entrada | Uma linha em "regras": toda decisão por vagas usa o lock `FOR UPDATE` do evento; `GATEWAY_DELAY_SCALE` só em testes |

**Banco:**

| Migração | Tabelas | Operação | Notas |
|---|---|---|---|
| `src/migrations/003_gateway.sql` | `tickets` | ALTER | Adiciona `gateway_outcome`, `gateway_resolve_at` e índice parcial para o worker |

## 5. Contratos de API

Toda rota exige `X-Api-Key: <PARTNER_API_KEY>` (padrão `catraca-parceiro-2026`). IDs são strings. Erros têm corpo exatamente `{"error":"<código>"}`.

**Erro comum a todas as rotas:**

| Código | HTTP | Quando |
|---|---|---|
| `unauthorized` | 401 | Cabeçalho ausente, vazio ou diferente da chave configurada (verificado antes de qualquer outra coisa, inclusive do corpo) |

### Endpoint: Listar eventos à venda
- **Método:** GET
- **Caminho:** `/api/partner/events`
- **Autenticação:** `X-Api-Key`

Sem corpo de requisição. Retorna eventos com `status='published'` (cancelado e rascunho ficam fora), ordenados por `starts_at` crescente.

**Resposta (200):**

| Campo | Tipo | Descrição |
|---|---|---|
| `[].id` | string | `evt_...` |
| `[].name` | string | Nome do evento |
| `[].startsAt` | string | ISO 8601 com deslocamento `-03:00` |
| `[].priceCents` | integer | Preço vigente em centavos |
| `[].availableSeats` | integer | `getSeats(...).available` (R05) |

```json
[
  { "id": "evt_8f2k", "name": "Jazz no Porão", "startsAt": "2026-12-05T21:00:00-03:00", "priceCents": 10000, "availableSeats": 2 }
]
```

### Endpoint: Comprar um ingresso
- **Método:** POST
- **Caminho:** `/api/partner/events/{eventId}/purchases`
- **Autenticação:** `X-Api-Key`

**Requisição:**

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `buyerEmail` | string | Sim | `^[^\s@]+@[^\s@]+\.[^\s@]+$` | E-mail do comprador (gravado em `buyer_email`) |
| `cardNumber` | string | Sim | `^\d{16}$` | Número do cartão; nunca é gravado, só o resultado do gateway |

Campos extras são ignorados. Corpo que não é JSON válido, não é objeto, ou tem campo com tipo diferente de string conta como corpo inválido.

```json
{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }
```

**Resposta (202):**

| Campo | Tipo | Descrição |
|---|---|---|
| `ticketId` | string | `tkt_...` |
| `code` | string | 8 caracteres `[A-Z0-9]` |
| `status` | string | Sempre `"pending"` |

```json
{ "ticketId": "tkt_51xq", "code": "K7Q2M9XA", "status": "pending" }
```

**Erros (nesta ordem, depois da chave):**

| Código | HTTP | Quando |
|---|---|---|
| `invalid_request` | 422 | Campo faltando, e-mail mal formado, cartão sem 16 dígitos, JSON inválido (avaliado antes de olhar o evento) |
| `event_not_available` | 404 | Evento inexistente, em rascunho ou cancelado |
| `sold_out` | 409 | `available <= 0` com o lock do evento obtido |

### Endpoint: Consultar ingresso
- **Método:** GET
- **Caminho:** `/api/partner/tickets/{ticketId}`
- **Autenticação:** `X-Api-Key`

Qualquer canal (`storefront` ou `partner`).

**Resposta (200):**

| Campo | Tipo | Descrição |
|---|---|---|
| `ticketId` | string | `tkt_...` |
| `code` | string | Código do ingresso |
| `eventId` | string | `evt_...` |
| `status` | string | `pending`, `confirmed`, `declined`, `cancelled` ou `refunded` |
| `checkedIn` | boolean | Valor de `tickets.checked_in` |

```json
{ "ticketId": "tkt_51xq", "code": "K7Q2M9XA", "eventId": "evt_8f2k", "status": "confirmed", "checkedIn": false }
```

**Erros:**

| Código | HTTP | Quando |
|---|---|---|
| `ticket_not_found` | 404 | Nenhum ingresso com esse id |

### Serviço interno provido a F04: `purchaseTicket`

| Parâmetro | Tipo | Descrição |
|---|---|---|
| `eventId` | string | Evento alvo |
| `buyerEmail` | string | E-mail do comprador (na vitrine, o e-mail da conta) |
| `cardNumber` | string | Validado `^\d{16}$` antes de tudo → `PurchaseError('invalid_card')` |
| `userId` | string ou null | Conta do participante (vitrine) ou `null` (API) |
| `channel` | `'storefront'` ou `'partner'` | Gravado em `tickets.channel` |

Retorno: `{ ticketId, code, status: 'pending' }`. Erros: `PurchaseError` com `code` `invalid_card`, `event_not_available` ou `sold_out`. Nenhum erro deixa ingresso gravado (rollback).

## 6. Modelo de dados

F03 não cria tabela; altera `tickets` (criada por F02).

**Tabela: `tickets` (colunas adicionadas)**

| Coluna | Tipo | Nulo | Padrão | Descrição |
|---|---|---|---|---|
| `gateway_outcome` | `text` | Sim | - | `approved` ou `declined`, decidido pelo gateway simulado na compra |
| `gateway_resolve_at` | `timestamptz` | Sim | - | Instante a partir do qual o worker aplica o resultado |

Colunas de F02 escritas por F03 na compra: `id`, `event_id`, `code`, `status='pending'`, `price_cents` (= `events.price_cents` lido sob lock), `buyer_email`, `user_id`, `channel`, `checked_in=false`.

**Índices:**

| Nome | Colunas | Tipo | Propósito |
|---|---|---|---|
| `ix_tickets_gateway_due` | `gateway_resolve_at` `WHERE status = 'pending'` | btree parcial | Consulta do worker a cada 500 ms |

**Restrições:**

| Restrição | Tipo | Definição | Propósito |
|---|---|---|---|
| `ck_tickets_gateway_outcome` | CHECK | `gateway_outcome IN ('approved','declined')` | Domínio do resultado |
| (F02) `tickets.code` | UNIQUE | `code` | Unicidade do código (R09) no banco |

**Migração (esboço):**

```sql
ALTER TABLE tickets
  ADD COLUMN gateway_outcome TEXT CONSTRAINT ck_tickets_gateway_outcome CHECK (gateway_outcome IN ('approved','declined')),
  ADD COLUMN gateway_resolve_at TIMESTAMPTZ;

CREATE INDEX ix_tickets_gateway_due ON tickets (gateway_resolve_at) WHERE status = 'pending';
```

**Atualização do worker (forma única):** `UPDATE tickets SET status = CASE gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END WHERE status = 'pending' AND gateway_resolve_at <= now()`.

## 7. Estratégia de testes

Todos com `node:test`, banco real do `compose.test.yaml`, `GATEWAY_DELAY_SCALE=0.01`, reset do banco via `test/helpers.js` entre testes, fixtures de evento e ingresso por SQL.

| Arquivo | Tipo | Alvo | Meta |
|---|---|---|---|
| `test/f03-gateway.test.js` | Unidade | `src/sales/gateway.js` | Todos os finais e limites de faixa |
| `test/f03-purchase.test.js` | Integração | `purchaseTicket` | Regras de compra, preço, código |
| `test/f03-concurrency.test.js` | Integração (HTTP) | Rajada contra o app | R07 em 10 rodadas |
| `test/f03-worker.test.js` | Integração | `resolveDueTickets` | Transições e guarda de pendente |
| `test/f03-partner-api.test.js` | Integração (supertest) | `/api/partner/*` | Contrato fixo, chave, ordem de erros |

**`test/f03-gateway.test.js`**

| Função | Descrição | Asserções |
|---|---|---|
| `final 0001 aprova em 2 a 4,5 s` | `random` fixado em 0 e em 1 | `approved`; `delayMs` em 2000 e 4500 |
| `final 0002 recusa rápido` | idem | `declined`; faixa 2–4,5 s |
| `final 0003 aprova lento` | idem | `approved`; faixa 30–39,5 s |
| `final 0004 recusa lento` | idem | `declined`; faixa 30–39,5 s |
| `outros finais recusam rápido` | `0005`, `9999`, `0000` | `declined`; faixa 2–4,5 s |
| `escala reduz o atraso` | `scale=0.01` | `delayMs` multiplicado por 0,01 |

**`test/f03-purchase.test.js`**

| Função | Descrição | Asserções |
|---|---|---|
| `cria ingresso pendente com preço vigente` | Evento publicado a 10000 | Ticket `pending`, `price_cents=10000`, `channel` gravado, `gateway_outcome` e `gateway_resolve_at` preenchidos |
| `preço pago não muda com o preço do evento` | Compra a 10000; `UPDATE events SET price_cents=15000`; nova compra | Primeiro ingresso continua 10000; segundo grava 15000 |
| `cartão inválido não cria ingresso` | `123`, 15 dígitos, letras | `PurchaseError('invalid_card')`; zero tickets |
| `evento inexistente, rascunho ou cancelado` | Três fixtures | `event_not_available`; zero tickets |
| `sem vaga recusa` | Lotação 1 com 1 pendente | `sold_out`; continua 1 ticket |
| `declined e refunded não ocupam vaga` | Lotação 1 com 1 `declined` e 1 `refunded` | Compra aceita |
| `código tem 8 caracteres e é único` | 200 compras em evento grande | Todos `^[A-Z0-9]{8}$`; distintos |
| `colisão de código é refeita` | Gerador injetado que repete um código existente na 1ª tentativa | Compra aceita com outro código |

**`test/f03-concurrency.test.js`**

| Função | Descrição | Asserções |
|---|---|---|
| `30 compras simultâneas em lotação 5 vendem 5 (10 rodadas)` | Para cada rodada, evento novo publicado lotação 5; 30 POSTs simultâneos via HTTP em porta efêmera | Exatamente 5 × 202 e 25 × 409 `sold_out`; 5 linhas em `tickets`; `getSeats().available = 0`; códigos distintos |
| `rajada em dois eventos ao mesmo tempo não interfere` | 2 eventos lotação 5, 60 POSTs intercalados | 5 ingressos em cada |

**`test/f03-worker.test.js`**

| Função | Descrição | Asserções |
|---|---|---|
| `aprovado vencido vira confirmed` | Ticket `pending`, `approved`, `resolve_at` no passado | `confirmed` |
| `recusado vencido vira declined e libera vaga` | idem com `declined` | `declined`; `available` sobe 1 |
| `não vencido continua pending` | `resolve_at` no futuro | `pending` |
| `resposta para não pendente é descartada` | Tickets `cancelled`, `refunded`, `confirmed`, `declined` com `resolve_at` vencido e resultado oposto | Status inalterado nos quatro |
| `worker inicia e para` | `startGatewayWorker` com intervalo curto; `stop()` | Ticket resolvido; nenhuma execução após `stop` |

**`test/f03-partner-api.test.js`**

| Função | Descrição | Asserções |
|---|---|---|
| `401 sem chave e com chave errada nas 3 rotas` | 6 chamadas | `401`, corpo `{"error":"unauthorized"}` |
| `401 vem antes de 422` | POST sem chave e corpo inválido | `401` |
| `listagem só publicados com campos exatos` | Rascunho, publicado, cancelado | 1 item; chaves exatamente `id,name,startsAt,priceCents,availableSeats`; `startsAt` termina em `-03:00` |
| `compra válida 202` | Evento publicado | `202` com chaves exatas e `status:"pending"` |
| `422 para cada corpo inválido` | `cardNumber:"123"`, sem campo, e-mail mal formado, JSON quebrado | `422 invalid_request` |
| `422 antes de 404` | Corpo inválido em evento inexistente | `422` |
| `404 inexistente e rascunho` | — | `404 event_not_available` |
| `409 sem vaga` | Lotação 1 ocupada | `409 sold_out` |
| `consulta de ingresso` | Ticket de canal `storefront` e `partner`; id inexistente | `200` com chaves exatas e `checkedIn:false`; `404 ticket_not_found` |

### Premissas (Assumptions)

1. **Desvios autorizados pelo orquestrador:** documentos em pt-BR; sem entrevista (PRD + esqueleto técnico resolvem as decisões); avisos de dependência/Foundation ignorados; sem issue no GitHub; único quality gate `./scripts/gates.sh`.
2. **Escopo:** o PRD não divide Core/Full para F03; a spec cobre a feature inteira.
3. **Convenções do projeto (esqueleto técnico, Step 1.3 em codebase vazio):** Node 22 ESM, Express 4, `pg` com SQL à mão, `node:test`, fixtures de teste por SQL em `test/helpers.js`, sem pasta de fixtures em disco (nenhum item do contrato usa arquivo), configuração só por variáveis com default no compose.
4. **Faixa de atraso efetiva** `[mín, máx − 0,5 s]` para compensar o polling de 500 ms (decisão desta spec; mantém a transição observável dentro das faixas do brief e do "em até 5 s" de F03-AC08).
5. **`clock_timestamp()`** em vez de `now()` para `gateway_resolve_at` (decisão desta spec).
6. **Validação do corpo:** campos devem ser strings; e-mail pela regex simples da Seção 5; JSON inválido conta como corpo inválido (`422`). O brief não fixa a regex.
7. **Formato de `startsAt`:** `-03:00` fixo (fuso único `America/Sao_Paulo`, sem horário de verão desde 2019), conforme esqueleto.
8. **Ordenação da listagem** por `starts_at` crescente (o contrato não fixa ordem).
9. **Formato do id do ingresso:** `tkt_` + 12 caracteres `[a-z0-9]` via `node:crypto`, salvo se F01/F02 já expuserem um helper de id, que então é reutilizado.
10. **Listagem com `getSeats` por evento** (N+1 consultas) para manter uma única definição de R05; volume do MVP é pequeno.
11. **Comparação da chave** com `crypto.timingSafeEqual` (boa prática; o brief só exige 401).
12. **Superfícies do contrato:** HTTP API, Worker, E2E e uma superfície de extensão `Gates` (`GATE`) para os critérios que o PRD define como "teste automatizado nos gates". Sem `## Service`: `purchaseTicket` é consumido por F04, mas nenhum critério de F03 o exercita diretamente e F04 cobre esse uso no próprio contrato.
13. **Preparation Pattern no contrato:** evento cancelado (F05 está fora do fecho F01–F02–F03) e ingresso de canal vitrine (F04 fora do fecho) aparecem como estado gravado diretamente no banco, nunca como resultado das features irmãs.
