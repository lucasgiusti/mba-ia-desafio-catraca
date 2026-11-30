# Spec: Compra na vitrine e Meus ingressos

## 1. Visão técnica

**O quê:** o canal de venda da vitrine para participantes. Cada evento à venda listado em `/` passa a mostrar, conforme quem está vendo, o formulário de compra (campo "Número do cartão" + botão "Comprar"), o link "Entre para comprar" ou o aviso `Ingressos esgotados`. O envio do formulário (`POST /eventos/:id/comprar`) chama o serviço de compra de F03 com o canal `storefront` e a conta do participante logado. A página `/meus-ingressos` lista os ingressos vinculados à conta logada, com nome do evento, rótulo do status e código.

**Por quê:** a compra pela vitrine precisa passar pelo mesmo serviço transacional que a API de parceiros (`purchaseTicket`, F03), para que lotação sob concorrência (R07), preço vigente (R03), código único (R09) e resolução assíncrona pelo gateway (R08) valham igualmente nos dois canais. F04 não tem regra de vaga nem de pagamento própria: ela só traduz o resultado do serviço em página HTML e vincula o ingresso à conta (o que alimenta o painel de F07 e "Meus ingressos").

**Escopo:**

**Incluído:**
- Oferta de compra na vitrine por evento, conforme a sessão: participante logado com vaga → formulário; visitante → "Entre para comprar"; organizador logado → sem formulário; evento sem vaga disponível → `Ingressos esgotados` no lugar do formulário (R07).
- Rota `POST /eventos/:id/comprar`: exige participante logado; chama `purchaseTicket({ eventId, buyerEmail: e-mail da conta, cardNumber, userId, channel: 'storefront' })`; sucesso redireciona para `/meus-ingressos`; erros re-renderizam a vitrine com a mensagem.
- Página `/meus-ingressos` (R09): só ingressos com `user_id` da conta logada; colunas Evento, Status (rótulo pt-BR), Código; sem sessão → `/entrar`.
- Mapeamento valor → rótulo de status: `pending` → pendente, `confirmed` → confirmado, `declined` → recusado, `cancelled` → cancelado, `refunded` → estornado.
- Contratos de entrada (Consome):
  - F01: sessão com a conta logada (`id`, `name`, `email`, `role`) e o middleware `requireParticipant`; link "Meus ingressos" no cabeçalho (já entregue por F01).
  - F02: rota/view da vitrine `GET /` com os eventos à venda e `getSeats(client, eventId)` para as vagas disponíveis de cada evento.
  - F03: `purchaseTicket(...)` (validação de cartão, lock do evento, criação do ingresso pendente com código e preço vigente) e o worker do gateway que muda o status depois.
- Contrato de saída (Provê): ingressos com `channel='storefront'` e `user_id` preenchido, com status, `price_cents` gravado e `checked_in`, na tabela `tickets` de F02 (consumidos por F07).

**Fora (desta feature):**
- Cancelamento do evento, página de gestão e qualquer arquivo de `src/cancellation/` ou `views/organizer/` (F05/F06/F07). F04 só trata o erro "evento indisponível" devolvido pelo serviço, seja qual for o motivo (inexistente, rascunho ou cancelado).
- Regra de vagas, validação de cartão, gateway e worker (F02/F03). F04 não reimplementa nenhuma delas.
- Atualização em tempo real (recarregar a página mostra o status novo), cancelamento/transferência pelo participante, mais de um ingresso por compra.

## 2. Impacto na arquitetura

| Componente | Caminho | Papel |
|---|---|---|
| Rotas da vitrine de compra | `src/storefront/routes.js` | `POST /eventos/:id/comprar`, `GET /meus-ingressos` |
| Consulta de ingressos da conta | `src/storefront/my-tickets.js` | lista ingressos por `user_id` com nome do evento |
| Oferta por evento | `src/storefront/offer.js` | decide `form` / `login` / `sold_out` / `none` para cada evento da vitrine |
| Rótulos de status | `src/storefront/status-labels.js` | mapa valor → rótulo pt-BR |
| Partial da oferta | `views/storefront/_offer.ejs` | formulário, link ou `Ingressos esgotados` |
| Página Meus ingressos | `views/storefront/my-tickets.ejs` | tabela Evento / Status / Código |
| Vitrine (F02) | rota `GET /` e sua view, entregues por F02 | passa a incluir `_offer.ejs` por evento e a área de mensagem de erro |
| Montagem do app | `src/app.js` | registra o router de `src/storefront/` |

```mermaid
graph TD
    P[Participante] --> V["GET / (vitrine F02 + _offer.ejs)"]
    V --> S["getSeats (F02)"]
    P --> C["POST /eventos/:id/comprar"]
    C --> RP["requireParticipant (F01)"]
    C --> PT["purchaseTicket (F03)"]
    PT --> DB[(PostgreSQL tickets/events)]
    W["gateway-worker (F03)"] --> DB
    P --> M["GET /meus-ingressos"]
    M --> Q["my-tickets.js"]
    Q --> DB
    F07["Painel F07"] -.lê tickets storefront.-> DB
```

## 3. Decisões técnicas

| Decisão | Abordagem escolhida | Alternativa considerada | Trade-off |
|---|---|---|---|
| Onde mora a regra de compra | Delegar 100% a `purchaseTicket` de F03 (mesma transação com `SELECT ... FOR UPDATE` do evento) | Validar vaga na rota da vitrine antes de chamar o serviço | Nenhuma verificação duplicada; a mensagem de esgotado vem do mesmo ponto atômico que decide a API, então a corrida carregamento→envio é tratada sem código extra |
| Resposta de erro do formulário | Re-renderizar a vitrine com a mensagem num bloco `role="alert"` no topo, com status HTTP do erro (422 cartão, 409 esgotado, 404 indisponível) | Redirect com flash na sessão | Sem estado de flash em cookie; o status HTTP deixa o erro verificável por curl |
| Sucesso da compra | `302` para `/meus-ingressos` (Post/Redirect/Get) | Renderizar a lista direto na resposta do POST | Recarregar não reenvia a compra; a primeira carga já mostra o ingresso `pendente` (atraso mínimo do gateway é 2 s) |
| Vínculo do ingresso ao participante | `user_id` = id da sessão; `buyer_email` = e-mail da conta | Vincular por e-mail | Ingressos da API com o mesmo e-mail nunca aparecem em "Meus ingressos" (R09, F04-AC05) |
| Vagas exibidas na vitrine | `getSeats` por evento listado (eventos pequenos, poucas linhas) | Uma consulta agregada nova | Reusa a regra única de F02; custo desprezível no MVP |

## 4. Componentes

**Backend:**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/storefront/routes.js` | Novo | Router Express da feature | `POST /eventos/:id/comprar` com `requireParticipant`; bloqueia organizador com 403; chama `purchaseTicket`; mapeia erros para mensagem + status; `GET /meus-ingressos` com `requireParticipant` |
| `src/storefront/offer.js` | Novo | Decisão da oferta por evento | recebe evento, vagas disponíveis e usuário da sessão; devolve `form` (participante, vaga > 0), `sold_out` (vaga ≤ 0, qualquer papel), `login` (visitante, vaga > 0) ou `none` (organizador, vaga > 0) |
| `src/storefront/my-tickets.js` | Novo | Leitura de "Meus ingressos" | `listTicketsByUser(client, userId)`: `tickets` ⨝ `events` por `user_id`, ordenado por `created_at desc` |
| `src/storefront/status-labels.js` | Novo | Rótulos | `pending`→`pendente`, `confirmed`→`confirmado`, `declined`→`recusado`, `cancelled`→`cancelado`, `refunded`→`estornado` |
| `src/app.js` | Modificado | Montagem | registra o router de `src/storefront/` |
| rota `GET /` de F02 | Modificado | Vitrine | anexa a cada evento listado `availableSeats` (via `getSeats`) e a oferta calculada por `offer.js`; aceita `errorMessage` opcional para a re-renderização após POST |

**Frontend (EJS):**

| Caminho | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `views/storefront/_offer.ejs` | Novo | Partial por evento | `form`: `<form method="post" action="/eventos/{id}/comprar">` com `<label>Número do cartão</label>` + input `name="cardNumber"` + botão "Comprar"; `login`: link "Entre para comprar" para `/entrar`; `sold_out`: texto `Ingressos esgotados`; `none`: nada |
| `views/storefront/my-tickets.ejs` | Novo | Página | título "Meus ingressos"; tabela com colunas Evento, Status, Código; vazio → `Você ainda não tem ingressos.` |
| view da vitrine de F02 | Modificado | Inclusão | inclui `_offer.ejs` dentro do bloco de cada evento e um bloco `role="alert"` com `errorMessage` no topo, quando presente |

**Banco:** nenhuma migração. F04 lê e escreve (via `purchaseTicket`) apenas `events` e `tickets` de `002_events_tickets.sql`/`003_gateway.sql`.

## 5. Contratos HTTP

Rotas de página (HTML renderizado no servidor). Autenticação por sessão em cookie (`cookie-session`, F01).

**Endpoint: comprar na vitrine**
- **Método:** POST
- **Caminho:** `/eventos/:id/comprar`
- **Autenticação:** sessão de participante (`requireParticipant`)
- **Content-Type:** `application/x-www-form-urlencoded`

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `cardNumber` | string | Sim | exatamente 16 dígitos `[0-9]` (validado por `purchaseTicket`) | Número do cartão |

Exemplo de corpo: `cardNumber=4000000000000001`

**Resposta de sucesso:** `302 Found`, `Location: /meus-ingressos`. Efeito: um ingresso `pending`, `channel='storefront'`, `user_id` = conta, `buyer_email` = e-mail da conta, `price_cents` = preço vigente do evento.

**Erros (ordem de avaliação):**

| Situação | Status HTTP | Corpo | Efeito |
|---|---|---|---|
| Sem sessão | 302 → `/entrar` | — | nenhum ingresso |
| Sessão de organizador | 403 | página sem formulário de compra | nenhum ingresso |
| Cartão fora de 16 dígitos (erro de cartão do serviço) | 422 | vitrine com `O número do cartão deve ter 16 dígitos` | nenhum ingresso |
| Evento inexistente, rascunho ou cancelado (`event_not_available`) | 404 | vitrine com `Evento indisponível` | nenhum ingresso |
| Sem vaga (`sold_out`) | 409 | vitrine com `Ingressos esgotados` | nenhum ingresso |

**Endpoint: Meus ingressos**
- **Método:** GET
- **Caminho:** `/meus-ingressos`
- **Autenticação:** sessão de participante (`requireParticipant`); sem sessão → `302 Location: /entrar`

**Resposta (200, HTML):** tabela com uma linha por ingresso da conta.

| Coluna | Origem | Exemplo |
|---|---|---|
| Evento | `events.name` | `Jazz no Porão` |
| Status | rótulo de `tickets.status` | `pendente` |
| Código | `tickets.code` | `K7Q2M9XA` |

Modelo de dados entregue à view:

```json
{
  "tickets": [
    { "eventName": "Jazz no Porão", "statusLabel": "pendente", "code": "K7Q2M9XA" }
  ]
}
```

## 6. Modelo de dados

Sem mudanças de esquema. Consultas usadas:

- Meus ingressos: `SELECT t.code, t.status, e.name AS event_name FROM tickets t JOIN events e ON e.id = t.event_id WHERE t.user_id = $1 ORDER BY t.created_at DESC`.
- Vitrine: `getSeats(client, eventId)` de F02 por evento listado.
- Escrita: apenas pelo `purchaseTicket` de F03 (insere em `tickets` com `user_id` e `channel='storefront'`). O índice `(event_id, status)` de F02 atende o cálculo de vagas; a lista por `user_id` é pequena no MVP (sem índice novo).

## 7. Estratégia de testes

Arquivo: `test/f04-storefront.test.js` (`node:test` + `supertest` contra `src/app.js`, banco real do `compose.test.yaml`, `GATEWAY_DELAY_SCALE` reduzido, reset e fixtures por SQL via `test/helpers.js`; o worker do gateway é acionado pela função de processamento exportada por F03).

| Teste | Descrição | Asserções |
|---|---|---|
| `vitrine mostra formulário para participante com vaga` | evento publicado com vaga, sessão de participante | HTML contém "Número do cartão", botão "Comprar" e `action="/eventos/{id}/comprar"` |
| `vitrine mostra "Entre para comprar" ao visitante` | sem sessão | link "Entre para comprar"; sem campo de cartão |
| `vitrine não mostra formulário ao organizador` | sessão de organizador | sem campo de cartão |
| `vitrine mostra esgotado sem vaga` | lotação 1 com 1 ingresso `pending` | `Ingressos esgotados`; sem campo de cartão para o evento |
| `compra aceita redireciona e cria ingresso pendente` | cartão `...0001` | 302 `/meus-ingressos`; 1 ingresso `pending`, `storefront`, `user_id` da conta, `price_cents` do evento |
| `compra sem sessão redireciona para /entrar` | sem cookie | 302 `/entrar`; 0 ingressos |
| `compra de organizador é recusada` | sessão de organizador | 403; 0 ingressos |
| `cartão de 15 dígitos e com letras é rejeitado` | `400000000000000`, `40000000000000AB` | 422; mensagem do cartão; 0 ingressos |
| `compra em evento esgotado` | lotação 1 ocupada | 409; `Ingressos esgotados`; contagem inalterada |
| `compra em evento em rascunho ou cancelado` | status `draft` e `cancelled` via SQL | 404; `Evento indisponível`; 0 ingressos |
| `corrida de vitrine respeita a lotação` | lotação 1; 10 POSTs simultâneos de participantes distintos | exatamente 1 redirect 302 e 9 respostas 409; 1 ingresso |
| `meus ingressos lista só a conta logada` | ingressos de duas contas + um da API com o mesmo e-mail | só os da conta; nenhum ingresso `partner` |
| `meus ingressos exibe rótulos de status` | um ingresso em cada status, via SQL | rótulos pendente, confirmado, recusado, cancelado, estornado |
| `status muda após o gateway` | compra `...0001` e `...0002`, worker processado | `confirmado` e `recusado` na página |
| `meus ingressos sem sessão` | sem cookie | 302 `/entrar` |

## Premissas

- Clarificação resolvida pelo PRD e pelo esqueleto técnico; sem entrevista. O que segue foi decidido pelo mais simples.
- Escopo: o PRD de F04 não tem divisão Core/Full; a spec cobre a feature inteira.
- `purchaseTicket` de F03 lança `PurchaseError` (`src/sales/errors.js`) com `code` `invalid_card`, `event_not_available` ou `sold_out` (spec de F03); F04 só os traduz para as mensagens de interface do PRD.
- O cartão é passado ao serviço como digitado (sem remover espaços); só 16 dígitos exatos são aceitos.
- Organizador que envia o formulário de compra recebe 403 sem criar ingresso (o PRD só diz que ele não vê o formulário).
- Mensagens de erro do POST aparecem num bloco no topo da vitrine re-renderizada, com status 422/409/404; o PRD fixa só o texto.
- Lista vazia em "Meus ingressos" exibe `Você ainda não tem ingressos.` (texto não fixado pelo PRD).
- O link "Entre para comprar" aponta para `/entrar`.
- A rota e a view da vitrine pertencem a F02; F04 as modifica de forma mínima (inclusão do partial e do bloco de mensagem), e não toca nos arquivos da página de gestão nem de cancelamento (escopo de F05, que roda em paralelo na mesma wave).
- Convenções do contrato (greenfield, do esqueleto): estado persistente produzido pela seed (contas) e, para eventos/ingressos, pela interface do organizador, pela API de parceiros ou por SQL via `docker compose exec -T db psql -U catraca -d catraca`; sem pasta de fixtures (nenhum item usa arquivo); configuração pelos defaults do `compose.yaml`; sem mocks externos (o gateway simulado é interno).
- Superfícies do contrato: HTTP API (as rotas de formulário e de página verificadas por curl com cookie jar, incluindo status, `Location` e efeito persistido), UI (navegador) e E2E (fluxos que cruzam vitrine, API de parceiros e banco), todas com sinal no PRD.
- Quality gate único: `./scripts/gates.sh`.
