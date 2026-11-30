# Spec: Cancelamento

## 1. Visão técnica

**O quê:** o organizador cancela, pela página de gestão, um evento publicado que é dele. Numa única transação, que trava a linha do evento, o evento passa a `cancelled`, os ingressos `confirmed` passam a `refunded` e os `pending` passam a `cancelled`. Depois disso o evento não pode mais ser editado, republicado nem cancelado de novo, e a página de gestão some com o formulário de edição e com os botões "Publicar" e "Cancelar evento".

**Por quê:** R11 exige um cancelamento irreversível que tire o evento da venda e encerre os ingressos em até 10 s, sem que uma resposta tardia do gateway desfaça nada. Na primeira tentativa do produto, evento cancelado continuava deixando gente entrar e o painel somava estorno como receita. Por isso o cancelamento grava estados terminais (`cancelled` no evento, `refunded`/`cancelled` nos ingressos) que o check-in (F06) e o painel (F07) só precisam ler. Fazer a troca de forma síncrona, na mesma transação, cumpre os 10 s com folga e não precisa de worker novo. A guarda contra resposta tardia já existe no worker de F03 (`WHERE status='pending'`).

**Escopo:**

**Incluído:**
- Rota `POST /organizador/eventos/:id/cancelar` (R11), protegida por `requireOrganizer` (F01) e `loadOwnedEvent` (F02, R13).
- Serviço `cancelEvent` em `src/cancellation/`: transação com `SELECT ... FOR UPDATE` no evento, estado → `cancelled`, ingressos `confirmed → refunded` e `pending → cancelled`. `declined` não muda.
- Partial `views/organizer/_cancel.ejs` com o botão "Cancelar evento", incluído em `views/organizer/manage.ejs` só quando o evento está publicado.
- Ajuste da página de gestão (`manage.ejs`, de F02): em evento cancelado, mostra o estado Cancelado, sem formulário de edição e sem os botões "Publicar" e "Cancelar evento". Os pontos de encaixe de check-in (F06) e painel (F07) continuam na página.
- Guarda de irreversibilidade nas rotas de edição e de publicação de F02: evento cancelado → `Evento cancelado não pode ser alterado`, sem efeito.
- Testes automatizados `test/f05-cancellation.test.js`, que rodam nos gates.

**Contratos de entrada (Consome):**
- F02: evento (`id`, `organizer_id`, `status`), `loadOwnedEvent`, página de gestão `views/organizer/manage.ejs`, rotas de edição/publicação, regra "à venda" (`status='published'`) e `getSeats` (disponíveis = 0 em evento cancelado).
- F03: tabela `tickets` (status), serviço de compra que recusa evento não publicado com `event_not_available` sob o mesmo lock do evento, e worker do gateway que só altera ingresso `pending`.

**Contratos de saída (Provê):**
- Evento com `status='cancelled'`, irreversível. Ingressos `refunded` (antes confirmados) e `cancelled` (antes pendentes). F06 e F07 leem isso direto do banco. F05 não cria nenhuma interface programática para elas.

**Fora desta feature (sem alteração aqui):**
- Vitrine, `POST /eventos/:id/comprar` e "Meus ingressos" (F04, wave paralela). O evento cancelado já sai da vitrine pelo filtro `status='published'` de F02. A mensagem `Evento indisponível` na compra pela vitrine é de F04.
- API de parceiros e worker do gateway (F03): F05 só depende do comportamento que eles já têm.

## 2. Impacto na arquitetura

| Componente | Caminho | Papel |
|---|---|---|
| Rotas de cancelamento | `src/cancellation/routes.js` | `POST /organizador/eventos/:id/cancelar` |
| Serviço de cancelamento | `src/cancellation/cancel-event.js` | transação atômica evento + ingressos |
| Montagem do Express | `src/app.js` | registra o router de cancelamento sob `/organizador` |
| Guarda de irreversibilidade | `src/events/routes.js` (F02) | edição e publicação rejeitam evento cancelado |
| Página de gestão | `views/organizer/manage.ejs` (F02) | esconde edição/publicação em cancelado, inclui `_cancel.ejs` em publicado, exibe mensagem de erro |
| Partial do botão | `views/organizer/_cancel.ejs` | formulário POST com o botão "Cancelar evento" |

```mermaid
graph TD
    O[Organizador] --> P["Página de gestão /organizador/eventos/:id"]
    P --> R["POST .../cancelar (src/cancellation/routes.js)"]
    R --> M1["requireOrganizer (F01)"]
    M1 --> M2["loadOwnedEvent (F02)"]
    M2 --> S["cancelEvent (src/cancellation/cancel-event.js)"]
    S --> DB[("PostgreSQL: events FOR UPDATE, tickets")]
    W["gateway-worker (F03) WHERE status='pending'"] --> DB
    C["purchaseTicket (F03) FOR UPDATE em events"] --> DB
    V["Vitrine e GET /api/partner/events (status='published')"] --> DB
```

## 3. Decisões técnicas

| Decisão | Abordagem escolhida | Alternativa considerada | Trade-off |
|---|---|---|---|
| Momento da troca de status dos ingressos | Síncrona, na mesma transação que marca o evento como `cancelled` | Job assíncrono que processa em até 10 s | A transação fica um pouco maior em eventos grandes. Em troca, não há estado intermediário nem worker novo, e os 10 s ficam cumpridos com folga |
| Serialização com compras e edição | `SELECT ... FROM events WHERE id=$1 FOR UPDATE` antes de tudo, o mesmo lock usado por F03 e F02 | Só `UPDATE ... WHERE status='published'` | O lock garante que nenhuma compra fica entre "evento ainda publicado" e o encerramento dos ingressos: quem chega depois vê `cancelled` e recebe `event_not_available` |
| Corrida com o worker do gateway | Nenhum código novo. O worker usa `WHERE status='pending'` e o `UPDATE` de tickets do cancelamento tem `WHERE status IN ('pending','confirmed')` | Lock explícito nos tickets | No READ COMMITTED, o Postgres reavalia o `WHERE` depois do lock de linha. Se o worker confirma primeiro, o cancelamento estorna. Se o cancelamento grava primeiro, o worker não acha mais `pending` |
| Rejeição pós-cancelamento | Edição, publicação e novo cancelamento de evento cancelado re-renderizam a página de gestão com status 409 e `Evento cancelado não pode ser alterado` | 422 | O esqueleto reserva 422 para validação de campo. Aqui é conflito de estado, por isso 409 |
| Resposta do cancelamento bem-sucedido | `303 See Other` para `/organizador/eventos/:id` (PRG) | Renderizar a página direto | Recarregar a página não reenvia o POST |
| Dados do gateway no ingresso cancelado | `gateway_outcome` e `gateway_resolve_at` ficam como estão | Zerar as colunas | Menos escrita. O worker ignora o ingresso porque ele já não está `pending` |

### Assumptions

- **A1 (decisão pelo mais simples):** cancelar um evento em rascunho por envio direto é rejeitado com status 409, re-renderizando a página de gestão com `Só evento publicado pode ser cancelado`, sem efeito. O PRD só fixa que o botão aparece para evento publicado. Escolhi este texto por ser o mínimo legível.
- **A2:** rejeição de evento cancelado (edição, publicação, novo cancelamento) usa HTTP 409 com a página de gestão re-renderizada e a mensagem `Evento cancelado não pode ser alterado` (texto do PRD).
- **A3:** não há confirmação ("tem certeza?") antes de cancelar: o PRD não pede, e um `confirm()` em JavaScript atrapalharia a verificação por curl.
- **A4:** a guarda de status na edição fica dentro da transação de edição de F02, logo depois do `FOR UPDATE`. A publicação usa `UPDATE ... WHERE status='draft'`, e a ausência de linha afetada em evento cancelado produz a mensagem de A2.
- **A5:** a convenção de fixtures segue o esqueleto: testes criam usuários, eventos e ingressos por SQL via `test/helpers.js`. Não há arquivos de fixture em disco, então o contrato não declara `Static inputs`.
- **A6:** a superfície do contrato é HTTP (rotas de formulário com sessão em cookie jar e API de parceiros), UI (navegador) e E2E (fluxo com o gateway real no modo padrão). Não há `## Service`, porque F06 e F07 consomem o estado pelo banco, não por função.
- **A7:** compras usadas para preparar ingressos nos itens do contrato são feitas pela API de parceiros (F03), para não depender de F04, que roda em paralelo.
- **A8:** quality gate único: `./scripts/gates.sh`.

## 4. Visão dos componentes

**Backend:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/cancellation/cancel-event.js` | Novo | Serviço de cancelamento | Abre transação (helper de `src/db.js`), trava o evento, valida estado (`published`), grava `cancelled` no evento e encerra ingressos. Retorna os contadores `{ refunded, cancelled }` ou erro tipado `EVENT_CANCELLED` / `EVENT_NOT_PUBLISHED` |
| `src/cancellation/routes.js` | Novo | Router Express | `POST /eventos/:id/cancelar` com `requireOrganizer` + `loadOwnedEvent`. Sucesso → 303 para a gestão. Erro → re-render de `organizer/manage` com 409 e a mensagem |
| `src/app.js` | Modificado | Montagem | `app.use('/organizador', cancellationRouter)` |
| `src/events/routes.js` | Modificado (F02) | Irreversibilidade | Edição e publicação de evento `cancelled` → 409 com `Evento cancelado não pode ser alterado`, sem gravar |

**Frontend (EJS):**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `views/organizer/_cancel.ejs` | Novo | Botão de cancelamento | `<form method="post" action="/organizador/eventos/<id>/cancelar">` com botão "Cancelar evento" |
| `views/organizer/manage.ejs` | Modificado (F02) | Página de gestão | Mostra o estado (Rascunho/Publicado/Cancelado). Inclui `_cancel.ejs` só em publicado. Esconde o formulário de edição e o "Publicar" em cancelado. Exibe `error` quando presente. Mantém os encaixes de F06/F07 |

**Banco:** nenhuma migração. Usa `events.status` e `tickets.status` de `002_events_tickets.sql` (F02).

## 5. Contratos de API

### Cancelar evento

- **Método:** POST
- **Caminho:** `/organizador/eventos/:id/cancelar`
- **Autenticação:** sessão de organizador (cookie-session). Sem sessão → 302 `/entrar`. Participante → 403 (F01).
- **Corpo:** vazio (`application/x-www-form-urlencoded` sem campos).

**Respostas:**

| Situação | Status | Corpo / cabeçalho |
|---|---|---|
| Evento publicado do organizador logado | 303 | `Location: /organizador/eventos/:id`. Banco: evento `cancelled`, `confirmed→refunded`, `pending→cancelled` |
| Evento já cancelado | 409 | HTML da página de gestão com `Evento cancelado não pode ser alterado` |
| Evento em rascunho | 409 | HTML da página de gestão com `Só evento publicado pode ser cancelado` |
| Evento inexistente ou de outro organizador | 404 | página sem nenhum dado do evento (via `loadOwnedEvent`), sem efeito |

**Exemplo:**
```
POST /organizador/eventos/evt_8f2k/cancelar
Cookie: session=...; session.sig=...

303 See Other
Location: /organizador/eventos/evt_8f2k
```

**Efeito persistido (antes → depois):**
```json
{
  "event":   { "id": "evt_8f2k", "status": "published" },
  "tickets": [ { "status": "confirmed" }, { "status": "pending" }, { "status": "declined" } ]
}
```
```json
{
  "event":   { "id": "evt_8f2k", "status": "cancelled" },
  "tickets": [ { "status": "refunded" }, { "status": "cancelled" }, { "status": "declined" } ]
}
```

### Edição e publicação de evento cancelado (guarda adicionada às rotas de F02)

| Rota | Situação | Status | Corpo |
|---|---|---|---|
| `POST /organizador/eventos/:id/editar` | evento `cancelled` | 409 | página de gestão com `Evento cancelado não pode ser alterado`; nenhuma coluna alterada |
| `POST /organizador/eventos/:id/publicar` | evento `cancelled` | 409 | idem; `status` continua `cancelled` |

### Efeitos observáveis em superfícies de outras features (sem código novo)

| Superfície | Comportamento após o cancelamento |
|---|---|
| `GET /` (F02) | evento ausente |
| `GET /api/partner/events` (F03) | evento ausente |
| `POST /api/partner/events/:id/purchases` (F03) | `404 {"error":"event_not_available"}`, nenhum ingresso criado |
| `GET /api/partner/tickets/:id` (F03) | `status` `refunded` / `cancelled` / `declined`, estável mesmo após o prazo do gateway |
| `/organizador` (F02) | evento listado com estado Cancelado |

### Tratamento de erros

| Caso | Comportamento |
|---|---|
| Edição, publicação ou novo cancelamento de evento cancelado | 409, `Evento cancelado não pode ser alterado`, dados inalterados |
| Cancelamento concorrente com compra | Serializado pelo lock do evento. Compra que adquire o lock depois vê `cancelled` e recebe `404 event_not_available` (API) ou `Evento indisponível` (vitrine, F04), sem criar ingresso. Compra que adquire antes cria o `pending`, que o cancelamento passa a `cancelled` |
| Resposta tardia do gateway | O worker de F03 só atualiza `status='pending'`, então nada muda |
| Evento de outro organizador ou inexistente | 404 sem dados, sem efeito |
| Falha no meio da transação | `ROLLBACK`. Evento e ingressos permanecem como estavam |

## 6. Modelo de dados

Sem tabela nem coluna nova. Transições usadas:

**Tabela `events`** (F02): `status` `published → cancelled`. Não existe transição saindo de `cancelled`. `updated_at = now()`.

**Tabela `tickets`** (F02/F03):

| De | Para | Quem |
|---|---|---|
| `confirmed` | `refunded` | cancelamento (F05) |
| `pending` | `cancelled` | cancelamento (F05) |
| `declined` | (inalterado) | — |
| `pending` | `confirmed`/`declined` | worker do gateway (F03), só enquanto `pending` |

Sequência SQL do serviço (descrição; a implementação usa o helper de transação de `src/db.js`):

```sql
BEGIN;
SELECT id, organizer_id, status FROM events WHERE id = $1 FOR UPDATE;
-- status = 'cancelled' -> erro EVENT_CANCELLED; status = 'draft' -> erro EVENT_NOT_PUBLISHED
UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1;
UPDATE tickets
   SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
 WHERE event_id = $1 AND status IN ('pending', 'confirmed');
COMMIT;
```

O índice `(event_id, status)` de F02 atende o `UPDATE` de tickets.

## 7. Estratégia de testes

Arquivo: `test/f05-cancellation.test.js` (`node:test` + `supertest` sobre `src/app.js`, banco real do `compose.test.yaml`, reset por `test/helpers.js`, `GATEWAY_DELAY_SCALE` reduzido).

| Teste | Tipo | Alvo |
|---|---|---|
| `test/f05-cancellation.test.js` | Integração | rota, serviço, guardas e interação com compra/worker |

| Função de teste | Descrição | Asserções |
|---|---|---|
| `cancela evento publicado e encerra ingressos` | evento com 1 `confirmed`, 1 `pending`, 1 `declined`; A envia cancelar | 303 para a gestão; evento `cancelled`; `refunded`, `cancelled`, `declined` |
| `página de gestão de publicado mostra Cancelar evento; rascunho não` | GET da gestão nos dois estados | presença/ausência do texto "Cancelar evento" |
| `página de evento cancelado não tem edição, Publicar nem Cancelar evento` | GET após cancelar | texto "Cancelado"; sem formulário de edição; sem "Publicar"; sem "Cancelar evento" |
| `edição de evento cancelado é rejeitada` | POST editar após cancelar | 409; mensagem `Evento cancelado não pode ser alterado`; colunas inalteradas |
| `publicação de evento cancelado é rejeitada` | POST publicar após cancelar | 409; `status` continua `cancelled` |
| `novo cancelamento é rejeitado` | POST cancelar duas vezes | segunda resposta 409 com a mensagem |
| `cancelamento de rascunho é rejeitado` | POST cancelar em rascunho | 409 `Só evento publicado pode ser cancelado`; continua `draft` |
| `outro organizador recebe 404` | B envia cancelar no evento de A | 404; evento continua `published` |
| `participante recebe 403 e visitante é redirecionado` | POST cancelar sem sessão / como participante | 302 `/entrar` / 403; evento inalterado |
| `resposta tardia do gateway não altera cancelado` | ingresso `pending` com `gateway_resolve_at` no passado é cancelado; roda um ciclo do worker | status continua `cancelled` |
| `evento cancelado some da vitrine e da API e recusa compra` | após cancelar | `/` sem o nome; `GET /api/partner/events` sem o id; compra → 404 `event_not_available`; nenhum ingresso novo |
| `cancelamento concorrente com compras não deixa ingresso pending` | dispara cancelamento e N compras em paralelo | nenhum ingresso `pending`/`confirmed` no evento ao final; compras após o cancelamento → `event_not_available` |
