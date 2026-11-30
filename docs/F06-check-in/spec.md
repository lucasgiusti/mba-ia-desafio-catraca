# Spec: Check-in

## 1. Visão técnica

**O quê:** o check-in na página de gestão do evento (`/organizador/eventos/{id}`). O organizador dono informa o código de um ingresso num campo "Código do ingresso" e o servidor avalia a lista ordenada de R10, devolvendo exatamente uma de cinco mensagens. Só o resultado `Entrada liberada` grava o check-in (`tickets.checked_in = true`), uma única vez, mesmo com envios simultâneos.

**Por quê:** a primeira tentativa do produto deixava entrar gente de evento cancelado. O check-in precisa ler, no mesmo momento e de forma consistente, o estado do evento (F02/F05) e o estado do ingresso (F03), valendo igualmente para ingressos da vitrine e da API. A avaliação da ordem de R10 fica toda no servidor, numa transação que trava a linha do evento, o que a serializa com o cancelamento (F05) e com outros check-ins do mesmo evento.

**Escopo:**

**Incluído:**
- Rota `POST /organizador/eventos/:id/checkin`, protegida por `requireOrganizer` (F01) e `loadOwnedEvent` (F02): evento de outro organizador ou inexistente → 404 sem dados e sem efeito (R13).
- Serviço `checkInTicket` com a ordem de R10: inválido (código vazio, inexistente ou de outro evento) → evento cancelado → não confirmado → já utilizado → entrada liberada (marca `checked_in`).
- Comparação exata do código, desconsiderando espaços nas pontas (maiúsculas e minúsculas diferem).
- Partial `views/organizer/_checkin.ejs` incluído na página de gestão (de F02), com o campo, o botão e a mensagem do último resultado acima do campo.
- Em evento cancelado, o campo continua disponível e a lista vale (escolha permitida por R10; ver Decisões).
- Entradas consumidas: página de gestão e `loadOwnedEvent` (F02); ingresso por código com `event_id`, `status`, `checked_in` na tabela `tickets` (F02/F03); estado `cancelled` do evento e ingressos `refunded`/`cancelled` (F05).
- Saída observável para outras features: `checked_in = true` exposto como `checkedIn: true` em `GET /api/partner/tickets/{ticketId}` (rota de F03, sem mudança) e contado pelo painel (F07, que lê a mesma coluna).

**Excluído:**
- Qualquer mudança no painel (F07), no cancelamento (F05) ou na API de parceiros (F03).
- Desfazer check-in, histórico de check-ins, leitura de QR code.
- Atualização em tempo real.

## 2. Impacto na arquitetura

| Componente | Caminho | Papel |
|---|---|---|
| Rotas do check-in | `src/checkin/routes.js` | POST do formulário, PRG com mensagem flash |
| Serviço do check-in | `src/checkin/checkin.js` | ordem de R10 em transação com lock do evento |
| Mensagens | `src/checkin/messages.js` | resultado → texto exato da interface |
| Partial da gestão | `views/organizer/_checkin.ejs` | campo, botão e mensagem do resultado |
| Página de gestão (F02) | `views/organizer/manage.ejs` | ganha uma linha de `include` do partial |
| Montagem do app (F01) | `src/app.js` | registra o router de check-in |

```mermaid
graph TD
    O[Organizador] -->|"POST /organizador/eventos/:id/checkin"| MW["requireOrganizer (F01)"]
    MW --> LOE["loadOwnedEvent (F02)"]
    LOE -->|"dono"| R["src/checkin/routes.js"]
    LOE -->|"outro organizador ou inexistente"| N404["404 sem dados"]
    R --> S["checkInTicket (src/checkin/checkin.js)"]
    S --> DB[("PostgreSQL: events FOR UPDATE, tickets")]
    R -->|"flash + 303"| G["GET /organizador/eventos/:id (F02)"]
    G --> P["views/organizer/_checkin.ejs"]
    DB -.->|"checked_in"| API["GET /api/partner/tickets/:id (F03)"]
    DB -.->|"checked_in"| PAINEL["painel (F07)"]
```

## 3. Decisões técnicas

| Decisão | Abordagem escolhida | Alternativa considerada | Trade-off |
|---|---|---|---|
| Resposta do POST | PRG: grava o resultado em `req.session.checkinResult` (cookie-session) e responde `303` para `/organizador/eventos/:id`; o partial exibe e limpa a mensagem | Renderizar `manage.ejs` direto no POST | O POST não precisa montar os dados de F02/F05/F07 da página (evita acoplar F06 ao painel, feito em paralelo); recarregar não reenvia o código. Custa um redirecionamento. |
| Consistência com cancelamento e envio duplo | Transação com `SELECT ... FROM events WHERE id=$1 FOR UPDATE`, depois leitura do ingresso e `UPDATE tickets SET checked_in=true WHERE id=$1 AND status='confirmed' AND checked_in=false` | Só o `UPDATE` condicional, sem lock | Segue a regra do esqueleto (lock da linha do evento); check-in e cancelamento do mesmo evento ficam serializados, então nunca sai `Entrada liberada` para evento já cancelado. O lock é curto. |
| Campo em evento cancelado | Campo continua disponível; a lista de R10 decide | Substituir o campo pela mensagem `Evento cancelado` | Um único caminho de código; código inexistente em evento cancelado dá `Ingresso inválido para este evento`, como R10 exige quando o campo existe. |
| Status HTTP dos resultados | Os cinco resultados (inclusive código vazio) são resultados de negócio: `303` e página `200` com a mensagem | `422` para código vazio | Código vazio é a situação 1 de R10 (`Ingresso inválido para este evento`), não erro de formulário. |
| Normalização do código | `trim()` nas pontas, comparação exata (sensível a maiúsculas) | Converter para maiúsculas | O PRD diz "comparado exatamente, desconsiderando espaços nas pontas". |

## 4. Componentes

**Backend:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/checkin/checkin.js` | Novo | Serviço `checkInTicket(client, eventId, rawCode)` | Normaliza o código; trava o evento; avalia a ordem de R10; grava `checked_in` só em entrada liberada; devolve uma chave de resultado (`invalid`, `event_cancelled`, `not_confirmed`, `already_used`, `admitted`) |
| `src/checkin/messages.js` | Novo | Mapa resultado → texto | `invalid` → `Ingresso inválido para este evento`; `event_cancelled` → `Evento cancelado`; `not_confirmed` → `Ingresso não confirmado`; `already_used` → `Ingresso já utilizado`; `admitted` → `Entrada liberada` |
| `src/checkin/routes.js` | Novo | Router Express | `POST /organizador/eventos/:id/checkin` com `requireOrganizer` + `loadOwnedEvent`; chama o serviço dentro do helper de transação de `src/db.js`; grava o flash; responde `303` |
| `src/app.js` | Modificado | Montagem | Registrar o router de check-in (uma linha) |

**Frontend (EJS):**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `views/organizer/_checkin.ejs` | Novo | Seção "Check-in" da página de gestão | Título `Check-in`; mensagem do último resultado acima do campo (`<p class="checkin-resultado" role="status">`), exibida uma vez e removida da sessão; formulário `POST .../checkin` com campo `code` rotulado "Código do ingresso" e botão "Fazer check-in" |
| `views/organizer/manage.ejs` | Modificado (de F02) | Ponto de encaixe | Uma linha `include('_checkin')`; nada mais muda |

**Banco:** nenhuma migração. Usa `events.status` e `tickets(code, event_id, status, checked_in)` criadas por F02 (`002_events_tickets.sql`).

## 5. Contratos de API

**Endpoint: Fazer check-in**
- **Método:** POST
- **Caminho:** `/organizador/eventos/:id/checkin`
- **Autenticação:** sessão de organizador (cookie-session); dono do evento

**Requisição (`application/x-www-form-urlencoded`):**

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `code` | string | Não | `trim()`; vazio é tratado como inválido | Código do ingresso |

**Exemplo:** `code=K7Q2M9XA`

**Resposta (dono do evento):** `303 See Other`, `Location: /organizador/eventos/:id`. O `GET` seguinte (rota de F02) responde `200` com a página de gestão e, acima do campo, exatamente uma das mensagens:

| Resultado | Condição (primeira verdadeira) | Mensagem | Efeito |
|---|---|---|---|
| `invalid` | código vazio, inexistente ou de outro evento | `Ingresso inválido para este evento` | nenhum |
| `event_cancelled` | evento com `status='cancelled'` | `Evento cancelado` | nenhum |
| `not_confirmed` | ingresso com status diferente de `confirmed` | `Ingresso não confirmado` | nenhum |
| `already_used` | `checked_in = true` (ou perdeu a corrida do `UPDATE`) | `Ingresso já utilizado` | nenhum |
| `admitted` | nenhuma das anteriores | `Entrada liberada` | `checked_in = true` |

**Erros:**

| Situação | Status HTTP | Corpo |
|---|---|---|
| Sem sessão | 302 → `/entrar` | (de `requireOrganizer`, F01) |
| Sessão de participante | 403 | sem conteúdo da área de organizador (F01) |
| Evento de outro organizador ou inexistente | 404 | sem nome, números ou ingressos do evento; nenhum ingresso alterado (F02 `loadOwnedEvent`) |

## 6. Modelo de dados

Sem tabelas ou colunas novas. Leituras e escritas:

- `SELECT id, status FROM events WHERE id = $1 FOR UPDATE` (evento já carregado e verificado por `loadOwnedEvent`).
- `SELECT id, status, checked_in FROM tickets WHERE code = $1 AND event_id = $2` (o índice único de `tickets.code`, de F02, atende a busca).
- `UPDATE tickets SET checked_in = true WHERE id = $1 AND status = 'confirmed' AND checked_in = false RETURNING id` — zero linhas → `already_used`.

## 7. Estratégia de testes

**Arquivos:**

| Arquivo | Tipo | Alvo | Meta |
|---|---|---|---|
| `test/f06-checkin.test.js` | Integração (banco real do `compose.test.yaml`, supertest) | serviço e rota do check-in | todos os ramos de R10, isolamento e concorrência |

Fixtures por SQL com `test/helpers.js` (eventos e ingressos inseridos diretamente, em qualquer status e canal), sessão de organizador obtida pelo formulário de entrada.

**Funções de teste (`node:test`, nomes literais):**

| Teste | Descrição | Asserções |
|---|---|---|
| `check-in: ingresso confirmado sem check-in → Entrada liberada` | ingresso `confirmed`, `checked_in=false` | 303; página seguinte com `Entrada liberada`; `checked_in=true` no banco |
| `check-in: mesmo código de novo → Ingresso já utilizado` | repete o envio | mensagem `Ingresso já utilizado`; `checked_in` continua `true` |
| `check-in: ingresso pending → Ingresso não confirmado` | `pending` | mensagem; `checked_in=false` |
| `check-in: ingresso declined → Ingresso não confirmado` | `declined` | mensagem; `checked_in=false` |
| `check-in: código inexistente → Ingresso inválido para este evento` | `ZZZZZZZZ` | mensagem |
| `check-in: código vazio → Ingresso inválido para este evento` | `code=""` e só espaços | mensagem; nada alterado |
| `check-in: ingresso de outro evento → Ingresso inválido para este evento` | código de outro evento publicado | mensagem; ingresso do outro evento intacto |
| `check-in: espaços nas pontas são desconsiderados` | `"  CODIGO  "` | `Entrada liberada` |
| `check-in: canal storefront e partner têm o mesmo resultado` | dois `confirmed`, um de cada canal | `Entrada liberada` nos dois |
| `ordem R10: ingresso de outro evento em evento cancelado → Ingresso inválido para este evento` | evento alvo cancelado, código de outro evento | mensagem de inválido |
| `ordem R10: ingresso com check-in em evento cancelado → Evento cancelado` | `refunded`, `checked_in=true`, evento cancelado | `Evento cancelado` |
| `ordem R10: ingresso refunded → Evento cancelado` | `refunded`, `checked_in=false` | `Evento cancelado`; `checked_in=false` |
| `ordem R10: ingresso pending → Ingresso não confirmado` | evento publicado, `pending` | `Ingresso não confirmado` |
| `check-in: envios simultâneos do mesmo código marcam uma única vez` | 2 POSTs em paralelo | um `Entrada liberada`, um `Ingresso já utilizado`; `checked_in=true` |
| `isolamento: organizador B recebe 404 no check-in de evento de A` | sessão de B | 404; corpo sem o nome do evento; `checked_in=false` |
| `acesso: participante 403 e visitante redirecionado no check-in` | sem sessão / participante | 302 `/entrar`; 403 |

**Cenários E2E (orientação):** no produto no ar, comprar pela API (cartões `0001`, `0002`, `0003`), cancelar um evento pela página de gestão e exercitar o campo pelo navegador, conferindo `checkedIn` em `GET /api/partner/tickets/{id}`.

## Premissas

- A1. Escopo: a feature não tem blocos Core/Full no PRD; spec cobre a feature inteira.
- A2. Convenções do projeto vêm do esqueleto técnico (Node 22 ESM, Express, EJS, `pg`, `node:test`, fixtures por SQL em `test/helpers.js`, módulo `src/checkin/`, partial `views/organizer/_checkin.ejs`); a base de código está vazia e nada foi descoberto além disso.
- A3. Nome do campo do formulário `code`, rótulo "Código do ingresso" (PRD), botão "Fazer check-in" e título de seção "Check-in" (texto do botão e do título não fixados pelo PRD; escolha mais simples).
- A4. PRG com flash em `req.session.checkinResult` em vez de renderizar a página no POST (ver Decisões).
- A5. Em evento cancelado o campo continua disponível (escolha permitida por R10 e F06-AC04).
- A6. Todos os cinco resultados respondem `303` → página `200`; código vazio é tratado como situação 1 de R10.
- A7. **Ingresso "da vitrine" (C1 de X-F06-F03-01) sem F04:** F04 não está no fecho de dependências de F06 (F02, F03, F05). O comportamento é coberto com ingressos criados pela API (F03) e, para o ingresso da vitrine, pelo Preparation Pattern: um ingresso inserido por SQL com `channel='storefront'`, vinculado ao participante da seed, `confirmed`, sem check-in, com código fixo `VITRINE1`. O serviço de check-in não distingue canal, e o teste de integração cobre os dois canais.
- A8. Gate único do projeto: `./scripts/gates.sh` (incluído sem pergunta).
- A9. Superfícies do contrato: HTTP (POST do formulário com cookie de sessão e consulta da API de parceiros), UI (navegador na página de gestão) e CLI (gates). Sem `## Service`: o serviço é usado só pela rota desta feature.
- A10. A página de gestão (`manage.ejs`) e `src/app.js` são tocados com uma linha cada; F07 roda em paralelo e também inclui um partial nessa página, então conflito de merge nessas linhas é esperado e trivial.

## Rastreabilidade PRD → spec

| Bloco do PRD (F06) | Destino |
|---|---|
| Consome (F02, F03, F05) | Visão técnica → Incluído (entradas consumidas); Modelo de dados |
| Capacidades | Seções 3, 4, 5 (ordem de R10, normalização, isolamento) |
| Experiência | Seção 4 (partial, mensagem acima do campo) e Decisões (PRG) |
| Tratamento de erros | Seção 5 (erros e resultados), Decisões (concorrência) |
