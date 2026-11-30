# Catraca

## 1. Resumo executivo

A Catraca vende ingressos para eventos pequenos: shows em bar, workshops e meetups. O MVP tem uma vitrine pública de eventos, contas de participante que compram e acompanham os próprios ingressos, uma área de organizador onde cada organizador cria, publica, cancela, faz o check-in e acompanha o painel dos próprios eventos, e uma API de parceiros com contrato fixo para sistemas externos que vendem ingressos.

O produto atende quatro papéis: visitante, participante, organizador (contas vindas da seed) e parceiro (sistema externo autenticado por chave). O valor central é que as regras R01 a R13 do brief valem quando as features se encontram: a lotação não é ultrapassada nem com compras simultâneas, compras da vitrine e da API contam igualmente na lotação, no painel, no check-in e no cancelamento, e evento cancelado não vende, não deixa ninguém entrar e não soma estorno como receita.

Em alto nível: a compra cria um ingresso pendente que já ocupa vaga e é respondida sem esperar o gateway de pagamento; o gateway simulado responde de forma assíncrona conforme o final do cartão e o ingresso passa a confirmado ou recusado. Tudo roda localmente com um único comando de subida, com seed e gateway simulado no modo padrão.

## 2. Problema e oportunidade

### O problema

**Features que funcionam sozinhas e quebram juntas**
- Na primeira tentativa, compra, check-in e cancelamento funcionavam cada um na própria sessão, mas não em conjunto.
- Evento cancelado continuava deixando gente entrar.

**Números errados no painel**
- O painel somava estorno como receita.

**Lotação estourada sob concorrência**
- Num pico de vendas, um show de 100 lugares vendeu 112 ingressos.

**Trabalho dado como pronto por quem o fez**
- Cada agente afirmava que a sua parte estava pronta, e estava apenas isoladamente.

### A oportunidade

- Features que quebram juntas → cada feature declara o que provê e o que consome (Seção 6), e cada dependência do grafo tem critério cross-feature (Seção 9).
- Evento cancelado deixando entrar → o check-in consulta o estado de cancelamento (R10, R11) e há critério cross-feature entre cancelamento e check-in.
- Painel somando estorno → o painel conta só confirmados na receita, com o preço gravado em cada ingresso (R03, R12), e há critério cross-feature entre cancelamento e painel.
- Lotação estourada → a compra garante a lotação sob concorrência (R07), provada por rajada de 30 compras simultâneas em lotação 5.
- Trabalho autodeclarado → os critérios da Seção 9 são observáveis (comando, tela, contagem) para que um avaliador separado do implementador os verifique.

## 3. Público-alvo

### Usuários principais

**Visitante**
- Não tem login.
- Vê a vitrine de eventos publicados e não cancelados.
- Não acessa a área de organizador.

**Participante**
- Cria a própria conta (nome, e-mail e senha), entra e sai.
- Compra ingressos na vitrine, um por compra, com cartão.
- Vê em "Meus ingressos" o evento, o status e o código de cada ingresso que comprou.

**Organizador**
- Não se cadastra pelo produto: as contas vêm da seed.
- Cria, edita, publica e cancela os próprios eventos, faz o check-in e vê o painel na página de gestão de cada evento.
- Só vê e opera os próprios eventos.

**Parceiro**
- Sistema externo que vende ingressos pela API de parceiros.
- Autentica-se com a chave de parceiro no cabeçalho `X-Api-Key`.
- Lista eventos à venda, compra um ingresso por chamada e consulta ingressos de qualquer canal.

### Perfil comportamental

Todos os papéis usam o produto localmente, no endereço documentado no README. Status novos (confirmação, recusa, estorno) aparecem ao recarregar a página ou repetir a consulta; não há atualização em tempo real.

## 4. Objetivos

### Objetivos do produto

- **Garantir** que as vagas ocupadas nunca passem da lotação, inclusive com compras simultâneas.
- **Responder** a compra sem esperar o gateway e refletir a resposta do gateway no status do ingresso.
- **Encerrar** completamente um evento cancelado: fora da venda, ingressos estornados ou cancelados, check-in bloqueado.
- **Contar** vitrine e API do mesmo jeito em lotação, painel, check-in e cancelamento.
- **Subir** o produto inteiro, com seed, a partir de um clone limpo, com um único comando.

### Métricas de sucesso

- Lotação: em duas rodadas, cada uma em evento novo com lotação 5, 30 compras simultâneas pela API resultam em exatamente 5 respostas 202 e 25 respostas 409.
- Compra: a resposta 202 sai com status `pending` antes da resposta do gateway (mínimo de 2 segundos), e com o cartão final `0001` o ingresso fica `confirmed` em até 5 segundos.
- Cancelamento: em até 10 segundos após cancelar, 100% dos confirmados estão `refunded` e 100% dos pendentes estão `cancelled`, e continuam assim 45 segundos após a compra com cartão final `0003`.
- Canais: os 6 números do painel conferidos nos passos 9, 10, 14 e 15 do Fluxo do avaliador batem com o estado dos ingressos, contando compras da vitrine e da API.
- Ambiente: 1 comando sobe tudo com a seed; após o comando de derrubar, 0 containers do projeto em `docker ps` e 0 portas do produto respondendo.

## 5. Histórias de usuário

### F01. Fundação e contas
- Como avaliador, quero subir o produto inteiro com um único comando a partir de um clone limpo, para testar sem nenhum outro passo.
- Como avaliador, quero derrubar tudo que a subida iniciou com um comando, e subir de novo sem erro, para repetir o fluxo.
- Como avaliador, quero rodar os gates (com testes automatizados) com um comando, para conferir que a main passa.
- Como agente de código, quero um AGENTS.md na raiz com comandos, regras e mapa dos artefatos, para começar a trabalhar sem depender de ninguém.
- Como sistema, quero carregar a seed com dois organizadores e um participante, podendo rodá-la de novo sem erro, para que as credenciais do README sempre funcionem.
- Como visitante, quero criar uma conta de participante com nome, e-mail e senha, para poder comprar ingressos.
- Como participante ou organizador, quero entrar com e-mail e senha e sair, para acessar só o que é meu.
- Como sistema, quero impedir participante e visitante de acessar a área de organizador.

### F02. Eventos, vagas e vitrine
- Como organizador, quero ver a lista dos meus eventos com o estado de cada um, para escolher qual operar.
- Como organizador, quero criar um evento com nome, data e hora de início, local, lotação e preço, para depois publicá-lo.
- Como organizador, quero editar um evento sem reduzir a lotação abaixo das vagas ocupadas, para ajustar lotação e preço.
- Como organizador, quero publicar um evento em rascunho, para colocá-lo à venda.
- Como organizador, quero uma página de gestão com endereço próprio para cada evento, para editar, publicar, cancelar, fazer o check-in e ver o painel.
- Como organizador, quero que outro organizador não veja nem opere meus eventos, nem pelo endereço direto.
- Como visitante, quero ver a vitrine com os eventos publicados e não cancelados.

### F03. Vendas, gateway e API de parceiros
- Como parceiro, quero listar os eventos à venda com preço e vagas disponíveis.
- Como parceiro, quero comprar um ingresso informando e-mail do comprador e cartão, e receber a resposta sem esperar o pagamento.
- Como parceiro, quero consultar um ingresso de qualquer canal pelo id, para saber status e check-in.
- Como sistema, quero processar o pagamento de forma assíncrona pelo gateway simulado e atualizar o status do ingresso.
- Como sistema, quero recusar compras sem vaga mesmo sob compras simultâneas, para nunca passar da lotação.

### F04. Compra na vitrine e Meus ingressos
- Como participante, quero comprar um ingresso na vitrine informando o número do cartão.
- Como participante, quero ver `Ingressos esgotados` quando não houver vaga.
- Como participante, quero ver em "Meus ingressos" o evento, o status e o código de cada ingresso que comprei.

### F05. Cancelamento
- Como organizador, quero cancelar um evento publicado na página de gestão, para encerrar as vendas.
- Como sistema, quero estornar os confirmados e cancelar os pendentes em até 10 segundos, ignorando respostas tardias do gateway.

### F06. Check-in
- Como organizador, quero informar o código de um ingresso na página de gestão e ver a mensagem que diz se a entrada está liberada ou por que não está.

### F07. Painel
- Como organizador, quero ver na página de gestão os confirmados, pendentes, check-ins, vagas disponíveis, receita e estornados do evento, contando vitrine e API.

## 6. Funcionalidades

### F01. Fundação e contas

**Provê:**
- Contas de organizador da seed (identificador, nome, e-mail), dois organizadores A e B (usado por F02)
- Contas de participante (identificador, nome, e-mail), criadas pela interface ou pela seed (usado por F04)

**Capacidades:**
- Aplicação Node 22 única (Express com páginas EJS renderizadas no servidor) e PostgreSQL 16, orquestrados por docker compose. Produto (`$WEB`) e API de parceiros (`$API`) no mesmo endereço local, documentado no README.
- Três comandos na raiz, documentados no README e no AGENTS.md:
  - subir: a partir de um clone limpo, constrói e sobe os containers, aplica as migrações e roda a seed, sem nenhum outro passo (sem instalar dependências na máquina, sem criar arquivo de ambiente);
  - derrubar: encerra todos os containers e a rede que a subida iniciou;
  - gates: roda os testes automatizados do projeto e termina com código 0 quando passam.
- Banco com migrações versionadas aplicadas na subida.
- Seed idempotente: cria (ou mantém, se já existirem) o organizador A, o organizador B e um participante, com as credenciais documentadas no README. Rodar a seed de novo não gera erro nem contas duplicadas.
- Chave de parceiro configurada no ambiente padrão, com o valor documentado no README.
- Modo padrão com gateway simulado; nenhuma chave de pagamento real é exigida nem existe na configuração.
- AGENTS.md na raiz com os comandos de subir, derrubar e gates, as regras do projeto (R01 a R13) e o mapa dos artefatos; CLAUDE.md na raiz aponta para o AGENTS.md.
- README com como rodar, endereços (`$WEB`, `$API`) e credenciais (organizador A, organizador B, participante da seed, chave de parceiro).
- Cadastro de participante: nome, e-mail e senha obrigatórios; e-mail em formato válido e único entre as contas. Não há cadastro de organizador pelo produto.
- Entrada única para participante e organizador por e-mail e senha; o papel vem da conta. Saída encerra a sessão.
- Área de organizador (rotas sob `/organizador`) restrita a contas de organizador (R13): visitante é redirecionado para a entrada; participante recebe 403 sem conteúdo da área.

**Experiência:**
- `/cadastro`: formulário com nome, e-mail e senha. Sucesso cria a conta de participante e abre a sessão, levando à vitrine. Erros mantêm o formulário com a mensagem do campo.
- `/entrar`: formulário de e-mail e senha. Organizador vai para `/organizador`; participante vai para a vitrine.
- Cabeçalho das páginas mostra "Entrar" e "Criar conta" sem sessão, e o nome do usuário com "Sair" com sessão; participante vê o link "Meus ingressos"; organizador vê o link da área de organizador.

**Tratamento de erros:**
- E-mail já cadastrado no cadastro: `E-mail já cadastrado`, nenhuma conta criada.
- Campo obrigatório vazio ou e-mail mal formado no cadastro: mensagem no campo, nenhuma conta criada.
- E-mail ou senha incorretos na entrada: `E-mail ou senha inválidos`, sem sessão.
- Visitante em rota de organizador: redirecionamento para `/entrar`; participante em rota de organizador: 403 sem dados.
- Seed executada com contas já existentes: termina sem erro e sem duplicar contas.

### F02. Eventos, vagas e vitrine

**Consome:**
- F01: conta de organizador (identificador), registrada como dona de cada evento criado

**Provê:**
- Evento (identificador, nome, data e hora de início, local, lotação, preço vigente em centavos, estado rascunho/publicado/cancelado, organizador dono) e a regra "à venda" = publicado e não cancelado (usado por F03, F04, F05, F06, F07)
- Cálculo de vagas ocupadas (pendentes + confirmados) e disponíveis (lotação − ocupadas; zero em evento cancelado) (usado por F03, F04, F07)
- Tabela de ingressos, criada vazia, com evento, código, status, preço pago, e-mail do comprador, conta do participante (opcional) e marca de check-in (usado por F03)
- Página de gestão do evento com endereço próprio e verificação de dono, como ponto de encaixe de cancelamento, check-in e painel (usado por F05, F06, F07)
- Vitrine pública com os eventos à venda (usado por F04)

**Capacidades:**
- Evento (R01): nome e local obrigatórios; data e hora de início no futuro, ao criar e ao editar; lotação inteira, mínimo 1; preço em reais, maior que zero, com até 2 casas decimais, gravado em centavos.
- Todo evento nasce rascunho (R02). Publicar muda para publicado; não há despublicar.
- Edição (R03): permitida em rascunho e publicado; a nova lotação não pode ser menor que as vagas ocupadas (R05) no momento da gravação, verificado de forma atômica em relação às compras do mesmo evento; mudança de preço vale só para compras posteriores (o preço pago fica gravado em cada ingresso, por F03).
- Página de gestão em `/organizador/eventos/{id}` (R04), com edição e publicação; cancelamento, check-in e painel encaixam-se nela (F05, F06, F07).
- Isolamento (R13): a lista em `/organizador` mostra só os eventos do organizador logado; página de gestão, edição e publicação de evento de outro organizador respondem 404 sem nenhum dado do evento (nome, números ou ingressos) e sem efeito.
- Vitrine em `/`, acessível sem login, lista só eventos publicados e não cancelados (R02), com nome, data e hora, local e preço.

**Experiência:**
- `/organizador`: lista dos próprios eventos com nome, data, estado (Rascunho, Publicado, Cancelado) e link para a página de gestão; botão "Novo evento".
- `/organizador/eventos/novo`: formulário com nome, data e hora de início, local, lotação e preço. Sucesso leva à página de gestão do evento criado, em Rascunho.
- Página de gestão: dados do evento, formulário de edição e botão "Publicar" (só em rascunho).

**Tratamento de erros:**
- Data de início no passado ao criar ou editar: `A data de início precisa estar no futuro`, nada gravado.
- Lotação menor que 1 ou não inteira, preço menor ou igual a zero, nome ou local vazio: mensagem no campo, nada gravado.
- Lotação menor que as vagas ocupadas: `A lotação não pode ser menor que as vagas ocupadas (N)`, lotação inalterada.
- Acesso a evento de outro organizador por endereço direto ou envio de formulário: 404 sem dados, evento inalterado.

### F03. Vendas, gateway e API de parceiros

**Consome:**
- F02: evento à venda (identificador, lotação, preço vigente em centavos, estado), cálculo de vagas disponíveis e tabela de ingressos

**Provê:**
- Serviço de compra de um ingresso (canal vitrine ou API) que valida o cartão, garante a lotação e cria o ingresso pendente com código e preço vigente, recusando com "esgotado" ou "evento indisponível" (usado por F04)
- Ingressos com identificador, código, evento, status (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`), preço pago, canal e marca de check-in (`checkedIn`), consultáveis por `GET /api/partner/tickets/{ticketId}` (usado por F04, F05, F06, F07)
- Atualização de status pelo gateway aplicada somente a ingresso ainda pendente (usado por F05)

**Capacidades:**
- Compra (R06): um ingresso por compra; o ingresso nasce `pending`, já ocupa vaga e a resposta sai sem esperar o gateway.
- Lotação sob concorrência (R07): a verificação de vaga e a criação do ingresso são atômicas por evento; sem vaga, a compra é recusada; as vagas ocupadas nunca passam da lotação, nem com compras simultâneas.
- Preço (R03): o ingresso grava o preço vigente do evento no momento da compra.
- Código (R09): cada ingresso recebe código único de 8 caracteres alfanuméricos maiúsculos (ex.: `K7Q2M9XA`), com unicidade garantida no banco.
- Cartão: exatamente 16 dígitos; fora disso a compra é rejeitada antes de criar o ingresso.
- Gateway simulado assíncrono (R08), modo padrão, sem chave:
  - final `0001`: aprovado em 2 a 5 s; `0002`: recusado em 2 a 5 s;
  - final `0003`: aprovado em 30 a 40 s; `0004`: recusado em 30 a 40 s;
  - qualquer outro final: recusado em 2 a 5 s.
  - Aprovado → `confirmed`; recusado → `declined`, liberando a vaga. A resposta só altera ingresso ainda `pending`.
  - O atraso pode ser reduzido por configuração apenas no ambiente de testes; o modo padrão segue a tabela.
- API de parceiros (contrato fixo), toda rota exige `X-Api-Key` com a chave de parceiro; sem ela ou com chave inválida: `401 {"error":"unauthorized"}`. IDs são strings (`evt_...`, `tkt_...`).
  - `GET /api/partner/events` → `200` com lista de `{id, name, startsAt, priceCents, availableSeats}` dos eventos publicados e não cancelados; `startsAt` em ISO 8601 com deslocamento; `availableSeats` conforme R05.
  - `POST /api/partner/events/{eventId}/purchases` com `{buyerEmail, cardNumber}` → `202 {ticketId, code, status:"pending"}`. Erros, nesta ordem após a chave: corpo inválido (campo faltando, e-mail mal formado, cartão sem 16 dígitos) → `422 {"error":"invalid_request"}`; evento inexistente, em rascunho ou cancelado → `404 {"error":"event_not_available"}`; sem vaga → `409 {"error":"sold_out"}`.
  - `GET /api/partner/tickets/{ticketId}` → `200 {ticketId, code, eventId, status, checkedIn}` para ingresso de qualquer canal; inexistente → `404 {"error":"ticket_not_found"}`.
- Compras pela API não ficam vinculadas a conta de participante, mas valem para lotação, painel, check-in e cancelamento como as da vitrine.

**Experiência:**
- Parceiro usa a API pela linha de comando (curl) conforme os exemplos do contrato. Status novos aparecem ao repetir a consulta do ingresso.

**Tratamento de erros:**
- Sem `X-Api-Key` ou chave inválida em qualquer das 3 rotas: `401 {"error":"unauthorized"}`.
- Corpo inválido: `422 {"error":"invalid_request"}`, nenhum ingresso criado.
- Evento inexistente, rascunho ou cancelado: `404 {"error":"event_not_available"}`, nenhum ingresso criado.
- Sem vaga, inclusive na disputa entre compras simultâneas: `409 {"error":"sold_out"}`, nenhum ingresso criado.
- Resposta do gateway para ingresso que já não está `pending`: descartada, status inalterado.

### F04. Compra na vitrine e Meus ingressos

**Consome:**
- F01: conta de participante (identificador), vinculada ao ingresso comprado na vitrine
- F02: eventos à venda na vitrine e vagas disponíveis de cada um
- F03: serviço de compra e ingressos (código, status) do participante

**Provê:**
- Ingressos vendidos pela vitrine, vinculados à conta do participante, com status, preço pago gravado e marca de check-in (usado por F07)

**Capacidades:**
- Só participante logado compra na vitrine (organizador logado não vê o formulário de compra); um ingresso por compra; cartão de 16 dígitos.
- Evento sem vaga disponível (R07): a vitrine exibe `Ingressos esgotados` no lugar do formulário de compra; tentativa que encontre o evento sem vaga também responde `Ingressos esgotados`.
- "Meus ingressos" em `/meus-ingressos` (R09): lista só os ingressos da conta logada, com nome do evento, rótulo do status (pendente, confirmado, recusado, cancelado, estornado) e código.

**Experiência:**
- Na vitrine, cada evento com vaga mostra, para participante logado, um campo "Número do cartão" e o botão "Comprar". Para visitante, mostra o link "Entre para comprar". Sem vaga, mostra `Ingressos esgotados`.
- Compra aceita leva a "Meus ingressos", com o novo ingresso `pendente`; recarregar a página mostra o status atualizado.
- "Meus ingressos" sem sessão redireciona para `/entrar`.

**Tratamento de erros:**
- Cartão sem 16 dígitos: `O número do cartão deve ter 16 dígitos`, nenhum ingresso criado.
- Evento sem vaga no envio: `Ingressos esgotados`, nenhum ingresso criado.
- Evento que deixou de estar à venda (cancelado) no envio: `Evento indisponível`, nenhum ingresso criado.
- Tentativa de compra sem sessão: redirecionamento para `/entrar`, nenhum ingresso criado.

### F05. Cancelamento

**Consome:**
- F02: evento (estado publicado, organizador dono) e a página de gestão
- F03: ingressos do evento (status) e a atualização de status do gateway restrita a ingresso pendente

**Provê:**
- Estado cancelado do evento, irreversível, e ingressos `refunded` (antes confirmados) e `cancelled` (antes pendentes) (usado por F06, F07)

**Capacidades:**
- Botão "Cancelar evento" na página de gestão, só para evento publicado (R11).
- Cancelar é irreversível: o evento sai da vitrine e da API, não vende mais (API responde `404 event_not_available`), não pode ser editado nem republicado; vagas disponíveis passam a zero (R05).
- Em até 10 s após o cancelamento, confirmados passam a `refunded` e pendentes a `cancelled`; recusados permanecem `declined`.
- Resposta do gateway que chegue depois não muda o status de nenhum ingresso do evento.
- Isolamento (R13): cancelamento de evento de outro organizador responde 404 sem efeito.

**Experiência:**
- Após cancelar, a página de gestão mostra o estado Cancelado, sem formulário de edição e sem botões "Publicar" e "Cancelar evento".

**Tratamento de erros:**
- Envio direto de edição, publicação ou novo cancelamento para evento cancelado: rejeitado com `Evento cancelado não pode ser alterado`, dados inalterados.
- Cancelamento concorrente com compra: a compra que chegar depois do cancelamento recebe `404 event_not_available` (API) ou `Evento indisponível` (vitrine), sem criar ingresso.
- Resposta tardia do gateway: descartada, status inalterado.
- Evento de outro organizador: 404, evento inalterado.

### F06. Check-in

**Consome:**
- F02: página de gestão e evento (identificador, organizador dono)
- F03: ingresso pelo código (evento, status, `checkedIn`)
- F05: estado cancelado do evento

**Capacidades:**
- Campo "Código do ingresso" na página de gestão (R10). A primeira situação verdadeira, nesta ordem, define a mensagem:
  1. código não existe ou é de outro evento: `Ingresso inválido para este evento`
  2. evento cancelado: `Evento cancelado`
  3. ingresso não confirmado: `Ingresso não confirmado`
  4. ingresso já passou pelo check-in: `Ingresso já utilizado`
  5. nenhuma das anteriores: `Entrada liberada`, e o ingresso fica marcado com check-in (`checkedIn: true`).
- Em evento cancelado, `Evento cancelado` pode aparecer no lugar do campo; se o campo continuar disponível, vale a lista.
- O código é comparado exatamente, desconsiderando espaços nas pontas.
- Isolamento (R13): check-in em evento de outro organizador responde 404 sem efeito.

**Experiência:**
- O organizador digita o código e envia; a página de gestão volta exibindo a mensagem do resultado acima do campo.

**Tratamento de erros:**
- Código vazio: `Ingresso inválido para este evento`, nada alterado.
- Envio duplo do mesmo código confirmado: a primeira resposta é `Entrada liberada` e a segunda `Ingresso já utilizado`; o ingresso é marcado uma única vez.
- Evento de outro organizador: 404, nenhum ingresso alterado.

### F07. Painel

**Consome:**
- F02: lotação do evento, cálculo de vagas disponíveis e página de gestão
- F03: ingressos do evento vendidos pela API (status, preço pago, `checkedIn`)
- F04: ingressos do evento vendidos pela vitrine (status, preço pago, `checkedIn`)
- F05: estado cancelado do evento e ingressos `refunded`

**Capacidades:**
- Na página de gestão, 6 números do evento, contando vitrine e API (R12):
  - Confirmados: ingressos `confirmed`, inclusive os com check-in;
  - Pendentes: ingressos `pending`;
  - Check-ins: ingressos `confirmed` com check-in;
  - Vagas disponíveis: conforme R05 (zero em evento cancelado);
  - Receita: soma do preço pago dos ingressos `confirmed`, em reais no formato `R$ 350,00`;
  - Estornados: ingressos `refunded`.
- Ingressos `declined` e `cancelled` não entram em nenhum número além de liberarem vaga.

**Experiência:**
- O painel aparece na página de gestão com os 6 rótulos acima e seus valores; recarregar a página atualiza os números.

## 7. Fora de escopo

**Ambiente**
- Deploy e qualquer ambiente além do local.

**Pagamento e comunicação**
- Gateway de pagamento real (o estorno é só o status do ingresso), e-mail e notificações.

**Interface**
- App mobile e qualidade visual: nenhum critério avalia design.
- Atualização em tempo real: recarregar a página para ver o status novo basta.

**Contas**
- Cadastro de organizador pelo produto.
- Recuperação ou troca de senha e edição de perfil.

**Ingressos e eventos**
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Despublicar ou excluir evento.

**Datas**
- Tratamento de fuso horário: o produto usa um fuso único (o fluxo só usa datas com pelo menos um dia de folga).

## 8. Grafo de dependências

| # | Feature | Prioridade | Dependências |
|---|---------|------------|--------------|
| F01 | Fundação e contas | 1 | Nenhuma |
| F02 | Eventos, vagas e vitrine | 1 | F01 |
| F03 | Vendas, gateway e API de parceiros | 1 | F02 |
| F04 | Compra na vitrine e Meus ingressos | 1 | F01, F02, F03 |
| F05 | Cancelamento | 1 | F02, F03 |
| F06 | Check-in | 1 | F02, F03, F05 |
| F07 | Painel | 1 | F02, F03, F04, F05 |

### Features de fundação
Estas features montam a infraestrutura compartilhada do projeto. Num projeto do zero, precisam ser implementadas em sequência, antes ou junto de qualquer feature que dependa delas:
- **F01 Fundação e contas** — scaffolding da aplicação Node/Express/EJS, docker compose com PostgreSQL, migrações, seed, comandos de subir/derrubar/gates, AGENTS.md e CLAUDE.md, sessão e autenticação, layout base e proteção da área de organizador.

### Waves de execução
Features da mesma wave podem ser construídas em paralelo. Uma wave só começa depois que todas as features das waves anteriores estão concluídas.

**Nota:** features de fundação (ver "Features de fundação" acima) não podem rodar em paralelo num projeto do zero, mesmo que apareçam juntas numa wave — compartilham arquivos de scaffolding e precisam ser implementadas em sequência até a base existir.

- **Wave 1**: F01
- **Wave 2**: F02
- **Wave 3**: F03
- **Wave 4**: F04, F05
- **Wave 5**: F06, F07

### Níveis de prioridade
- **1** = Essencial — o produto não funciona sem ela
- **2** = Importante — agrega valor significativo
- **3** = Desejável — melhoria incremental

```mermaid
graph TD
  F01[F01 Fundação] --> F02[F02 Eventos]
  F02 --> F03[F03 Vendas]
  F01 --> F04[F04 Vitrine]
  F02 --> F04
  F03 --> F04
  F02 --> F05[F05 Cancelamento]
  F03 --> F05
  F02 --> F06[F06 Check-in]
  F03 --> F06
  F05 --> F06
  F02 --> F07[F07 Painel]
  F03 --> F07
  F04 --> F07
  F05 --> F07
```

## 9. Critérios de aceite

Convenções: `$WEB` e `$API` são o endereço do produto e da API de parceiros (o mesmo, informado no README); `$KEY` é a chave de parceiro; A, B e o participante da seed são as contas da seed. "Comando de subir/derrubar/gates" são os comandos documentados no README e no AGENTS.md.

### F01. Fundação e contas
- [ ] **F01-AC01** — Em uma pasta vazia, após `git clone` e o comando de subir (único passo), `curl -s -o /dev/null -w "%{http_code}" $WEB/` responde `200` e as credenciais de A, B e do participante da seed (README) entram com sucesso.
- [ ] **F01-AC02** — A subida não exige nenhuma variável ou arquivo de chave de pagamento; nenhum arquivo versionado contém chave de gateway real, e o produto vende no modo simulado (comprovado em F03-AC08).
- [ ] **F01-AC03** — Após o comando de derrubar, `curl $WEB/` falha por conexão recusada, nenhuma outra porta publicada pela subida responde e `docker ps` não lista nenhum container do projeto.
- [ ] **F01-AC04** — Após derrubar, o comando de subir roda de novo sem erro (inclusive a seed), e as credenciais da seed continuam funcionando.
- [ ] **F01-AC05** — Executar a seed duas vezes seguidas termina sem erro nas duas e o banco contém exatamente uma conta para cada e-mail da seed (A, B, participante).
- [ ] **F01-AC06** — O comando de gates termina com código de saída 0 na main e sua saída mostra a execução de testes automatizados (quantidade de testes executados maior que zero).
- [ ] **F01-AC07** — O AGENTS.md da raiz contém os comandos de subir, derrubar e gates, as regras do projeto (R01 a R13) e o mapa dos artefatos; o CLAUDE.md da raiz aponta para o AGENTS.md.
- [ ] **F01-AC08** — O README traz pré-requisitos, comandos de subir, derrubar e gates, endereços `$WEB` e `$API` e as credenciais de A, B, participante da seed e a chave de parceiro.
- [ ] **F01-AC09** — Em `/cadastro`, nome, e-mail novo e senha criam uma conta de participante e abrem a sessão (cabeçalho mostra o nome e "Sair"); repetir com o mesmo e-mail exibe `E-mail já cadastrado`; campo vazio ou e-mail mal formado é rejeitado; nos dois casos de erro nenhuma conta é criada.
- [ ] **F01-AC10** — Em `/entrar`, credenciais corretas abrem a sessão (organizador vai para `/organizador`, participante para a vitrine); senha errada exibe `E-mail ou senha inválidos` sem sessão; após "Sair", abrir `/meus-ingressos` redireciona para `/entrar`.
- [ ] **F01-AC11** — Não existe cadastro de organizador: toda conta criada por `/cadastro` é de participante e, ao entrar, não acessa `/organizador`.
- [ ] **F01-AC12** — (R13) Sem sessão, `GET /organizador` redireciona para `/entrar`; com sessão de participante, responde 403 sem conteúdo da área de organizador.

### F02. Eventos, vagas e vitrine
- [ ] **F02-AC01** — (R01, R02) Como A, criar evento com nome, local, data no mês seguinte, lotação 2 e preço R$ 100,00 grava o evento em Rascunho, que aparece na lista de `/organizador` de A com link para a página de gestão.
- [ ] **F02-AC02** — (R01) Criar evento com a data de ontem é rejeitado com `A data de início precisa estar no futuro` e a lista de A não ganha evento; editar um evento existente para uma data passada também é rejeitado e a data gravada não muda.
- [ ] **F02-AC03** — (R01) Lotação 0, lotação não inteira, preço 0, preço negativo, nome vazio ou local vazio são rejeitados ao criar e ao editar, sem gravar.
- [ ] **F02-AC04** — (R02) Deslogado, a vitrine `/` não mostra o evento em rascunho; após "Publicar" na página de gestão, o evento aparece na vitrine com nome, data e hora, local e preço.
- [ ] **F02-AC05** — (R04) Cada evento tem página de gestão em `/organizador/eventos/{id}`, endereço distinto por evento, com edição e publicação; abrir o endereço diretamente (nova aba, mesma sessão de A) mostra a mesma página.
- [ ] **F02-AC06** — (R13) Como B, a lista de `/organizador` não mostra eventos de A; abrir a página de gestão de um evento de A responde 404 sem nome, números ou ingressos do evento; enviar edição ou publicação para o evento de A responde 404 e o evento permanece inalterado.
- [ ] **F02-AC07** — (R05) Teste automatizado nos gates: evento com lotação 5 e ingressos 1 `pending`, 1 `confirmed`, 1 `declined` e 1 `refunded` resulta em vagas ocupadas 2 e disponíveis 3; o mesmo evento no estado cancelado resulta em disponíveis 0.
- [ ] **F02-AC08** — (R03) Teste automatizado nos gates: evento com 2 vagas ocupadas rejeita edição para lotação 1 com a mensagem de lotação e aceita edição para lotação 2 e 3.
- [ ] **F02-AC09** — (R03) Editar o preço de um evento publicado de R$ 100,00 para R$ 150,00 é aceito e a página de gestão mostra o novo preço.

### F03. Vendas, gateway e API de parceiros
- [ ] **F03-AC01** — Nas três rotas (`GET /api/partner/events`, `POST /api/partner/events/{id}/purchases`, `GET /api/partner/tickets/{id}`), sem o cabeçalho `X-Api-Key` e com uma chave errada, a resposta é `401` com corpo exatamente `{"error":"unauthorized"}` (6 chamadas).
- [ ] **F03-AC02** — (R02) `curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"` responde `200` com uma lista em que cada item tem exatamente `id` (string), `name`, `startsAt` (ISO 8601 com deslocamento), `priceCents` (inteiro) e `availableSeats` (inteiro), contendo só eventos publicados e não cancelados.
- [ ] **F03-AC03** — (R06) Uma compra válida responde `202` com `{"ticketId":"...","code":"...","status":"pending"}` em menos de 2 segundos (`curl -w "%{time_total}"`), e a listagem imediatamente seguinte mostra `availableSeats` do evento reduzido em 1.
- [ ] **F03-AC04** — Compra com `"cardNumber":"123"`, sem `buyerEmail`, sem `cardNumber` ou com e-mail mal formado responde `422` com `{"error":"invalid_request"}` e não altera `availableSeats`; corpo inválido para evento inexistente também responde `422` (ordem de verificação).
- [ ] **F03-AC05** — Compra válida para id inexistente ou evento em rascunho responde `404` com `{"error":"event_not_available"}`, sem criar ingresso.
- [ ] **F03-AC06** — (R07) Compra válida em evento publicado sem vaga disponível responde `409` com `{"error":"sold_out"}`, sem criar ingresso.
- [ ] **F03-AC07** — (R07) Em duas rodadas, cada uma em evento novo publicado com lotação 5, o comando do passo 15 do Fluxo do avaliador (30 compras simultâneas, `xargs -P 30`) imprime exatamente `5 202` e `25 409`; após cada rodada, o evento tem exatamente 5 ingressos e `availableSeats` 0. Os gates incluem um teste automatizado de compras simultâneas que verifica a mesma propriedade.
- [ ] **F03-AC08** — (R08) Compra com final `0001` fica `confirmed` em até 5 s (`GET /api/partner/tickets/{id}`); final `0002` fica `declined` em até 5 s; final `0005` fica `declined` em até 5 s; final `0003` continua `pending` 25 s após a compra e está `confirmed` 45 s após; final `0004` continua `pending` 25 s após e está `declined` 45 s após.
- [ ] **F03-AC09** — (R05, R06, R08) Em evento com lotação 2, uma compra `0004` e uma `0001` levam `availableSeats` a 0 e uma terceira compra antes de 30 s da compra `0004` responde `409 sold_out`; 45 s após a compra `0004`, o ingresso está `declined` e `availableSeats` é 1.
- [ ] **F03-AC10** — (R09) Todos os ingressos criados (inclusive os 10 das rajadas de F03-AC07) têm códigos distintos de 8 caracteres; no banco, a contagem de códigos distintos é igual à de ingressos.
- [ ] **F03-AC11** — `GET /api/partner/tickets/{ticketId}` de ingresso existente responde `200` com exatamente `ticketId`, `code`, `eventId`, `status` e `checkedIn` (`false` para ingresso sem check-in); de id inexistente responde `404` com `{"error":"ticket_not_found"}`.
- [ ] **F03-AC12** — (R03) Teste automatizado nos gates: ingresso criado com o evento a 10000 centavos grava preço pago 10000; após o preço do evento mudar para 15000, o ingresso anterior continua com 10000 e uma nova compra grava 15000.
- [ ] **F03-AC13** — (R08) A resposta do gateway para um ingresso que já não está `pending` não altera seu status (teste automatizado nos gates).

### F04. Compra na vitrine e Meus ingressos
- [ ] **F04-AC01** — Na vitrine, participante logado vê, em cada evento com vaga, o campo "Número do cartão" e o botão "Comprar"; visitante vê "Entre para comprar" e não consegue comprar sem sessão.
- [ ] **F04-AC02** — (R06, R08, R09) Participante compra com `4000000000000001`; "Meus ingressos" mostra o ingresso com o nome do evento, status `pendente` e código; recarregando em até 5 s, o status é `confirmado`.
- [ ] **F04-AC03** — Compra na vitrine com cartão de 15 dígitos ou com letras exibe `O número do cartão deve ter 16 dígitos` e "Meus ingressos" não ganha ingresso.
- [ ] **F04-AC04** — (R07) Para evento publicado sem vaga, a vitrine exibe `Ingressos esgotados` no lugar do formulário; se o evento esgotar entre o carregamento da vitrine e o envio, a tentativa exibe `Ingressos esgotados` e nenhum ingresso é criado.
- [ ] **F04-AC05** — (R09) "Meus ingressos" mostra só os ingressos da conta logada: com o participante da seed, os ingressos comprados pela conta nova não aparecem; ingressos comprados pela API não aparecem para nenhum participante.
- [ ] **F04-AC06** — (R08) Compra na vitrine com `4000000000000002` aparece como `recusado` em "Meus ingressos" em até 5 s.
- [ ] **F04-AC07** — Sem sessão, `/meus-ingressos` redireciona para `/entrar`.

### F05. Cancelamento
- [ ] **F05-AC01** — (R11) A página de gestão de evento publicado mostra "Cancelar evento"; a de evento em rascunho não mostra. Após cancelar, a página mostra o estado Cancelado e a lista de `/organizador` também.
- [ ] **F05-AC02** — (R11) Após cancelar, o evento some da vitrine (deslogado e como participante) e de `GET /api/partner/events`.
- [ ] **F05-AC03** — (R11) Após cancelar, `POST /api/partner/events/{id}/purchases` válido responde `404` com `{"error":"event_not_available"}`.
- [ ] **F05-AC04** — (R11) A página de gestão do evento cancelado não exibe formulário de edição nem os botões "Publicar" e "Cancelar evento"; envio direto de edição ou publicação é rejeitado e os dados do evento não mudam (não pode ser editado nem republicado).
- [ ] **F05-AC05** — (R11) Em até 10 s após cancelar, ingresso antes `confirmed` está `refunded`, ingresso antes `pending` está `cancelled` e ingresso `declined` continua `declined` (`GET /api/partner/tickets/{id}`).
- [ ] **F05-AC06** — (R11) Ingresso comprado com final `0003` e pendente no cancelamento continua `cancelled` 45 s após a compra; com final `0004`, idem.
- [ ] **F05-AC07** — (R13) Como B, envio de cancelamento para evento de A responde 404 e o evento continua publicado e na vitrine.

### F06. Check-in
- [ ] **F06-AC01** — (R10) Em evento publicado, o código de um ingresso `confirmed` sem check-in exibe `Entrada liberada`; o mesmo código de novo exibe `Ingresso já utilizado`.
- [ ] **F06-AC02** — (R10) O código de um ingresso `pending` ou `declined` do evento exibe `Ingresso não confirmado`.
- [ ] **F06-AC03** — (R10) O código `ZZZZZZZZ` (inexistente) e o código de um ingresso de outro evento exibem `Ingresso inválido para este evento`.
- [ ] **F06-AC04** — (R10) Em evento cancelado, o código de um ingresso do evento exibe `Evento cancelado`, ou a mensagem `Evento cancelado` aparece no lugar do campo; se o campo estiver disponível, um código inexistente exibe `Ingresso inválido para este evento` (ordem da lista).
- [ ] **F06-AC05** — (R10) Teste automatizado nos gates cobre a ordem da lista: ingresso de outro evento cancelado → inválido; ingresso com check-in em evento cancelado → `Evento cancelado`; ingresso `refunded` → `Evento cancelado`; ingresso `pending` → `Ingresso não confirmado`.
- [ ] **F06-AC06** — (R13) Como B, envio de check-in para evento de A responde 404 e o ingresso continua com `checkedIn: false`.

### F07. Painel
- [ ] **F07-AC01** — (R12) A página de gestão mostra os rótulos Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados, com a receita no formato `R$ 0,00`.
- [ ] **F07-AC02** — (R05, R12) Evento publicado de lotação 5 sem compras mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 5, Receita R$ 0,00 e Estornados 0.
- [ ] **F07-AC03** — (R12) Teste automatizado nos gates: evento com ingressos 2 `confirmed` (um com check-in, preços pagos 10000 e 15000), 1 `pending`, 1 `declined`, 1 `refunded` e 1 `cancelled` resulta em Confirmados 2, Pendentes 1, Check-ins 1, Receita R$ 250,00 e Estornados 1.
- [ ] **F07-AC04** — (R13) Como B, a página de gestão de evento de A não exibe nenhum número do painel.

### Integração entre features

Cada critério indica a aresta do grafo que cobre (consumidora → provedora).

- [ ] **X-F02-F01-01** — Aresta F02→F01. (R13) Organizador A da seed entra e cria um evento: o evento aparece na lista de `/organizador` de A e não na de B, que recebe 404 sem dados ao abrir a página de gestão dele (passo 11 do Fluxo do avaliador).
- [ ] **X-F02-F01-02** — Aresta F02→F01. (R13) Com sessão do participante da seed e deslogado, o endereço da página de gestão de um evento de A não exibe nenhum dado do evento (participante: 403; visitante: redirecionado para `/entrar`).
- [ ] **X-F03-F02-01** — Aresta F03→F02. (R02, R05) Evento criado em rascunho por A não aparece em `GET /api/partner/events` e compra nele responde `404 event_not_available`; após publicar, aparece com `availableSeats` 2 e `priceCents` 10000 (passos 2 e 4).
- [ ] **X-F03-F02-02** — Aresta F03→F02. (R03, R05) Com 2 vagas ocupadas por compras (vitrine e API) em E1 de lotação 2, editar a lotação para 1 é rejeitado; editar o preço para R$ 150,00 e a lotação para 3 é aceito e a listagem passa a mostrar `availableSeats` 1 e `priceCents` 15000 (passo 9).
- [ ] **X-F04-F01-01** — Aresta F04→F01. (R09) Conta de participante criada em `/cadastro` compra na vitrine e o ingresso aparece em "Meus ingressos" dessa conta; entrando com o participante da seed, esse ingresso não aparece (passo 5).
- [ ] **X-F04-F02-01** — Aresta F04→F02. (R02, R05, R07) Evento publicado com vaga aparece na vitrine com o formulário de compra; evento em rascunho não aparece; quando as vagas disponíveis chegam a 0, a vitrine passa a exibir `Ingressos esgotados` para esse evento.
- [ ] **X-F04-F03-01** — Aresta F04→F03. (R06, R08) Compra na vitrine com `4000000000000001` reduz em 1 o `availableSeats` de `GET /api/partner/events` imediatamente após a compra e o ingresso fica `confirmado` em "Meus ingressos" em até 5 s (passos 5 e 6).
- [ ] **X-F04-F03-02** — Aresta F04→F03. (R07) Após a compra pela API com `4000000000000004` esgotar E1, antes de 30 s uma compra pela API responde `409 sold_out` e a vitrine exibe `Ingressos esgotados` para o participante; 45 s após a compra `0004`, o ingresso está `declined` e a vitrine volta a oferecer a compra (passos 6 a 8).
- [ ] **X-F05-F02-01** — Aresta F05→F02. (R04, R11) Cancelar E3 pela página de gestão o retira da vitrine, mantém E3 na lista de `/organizador` de A como Cancelado e a página de gestão de E3 não permite editar (passo 13).
- [ ] **X-F05-F03-01** — Aresta F05→F03. (R11) Com E3 de lotação 5, compras pela API `0003` (T5) e `0001` (T6), T6 `confirmed` e cancelamento antes de 30 s da compra de T5: E3 some de `GET /api/partner/events`, compra em E3 responde `404 event_not_available`, em até 10 s T6 está `refunded` e T5 `cancelled`, e 45 s após a compra de T5, T5 continua `cancelled` (passos 12 a 14).
- [ ] **X-F06-F02-01** — Aresta F06→F02. (R04, R10, R13) O check-in fica na página de gestão de E1; o código C3 de um ingresso confirmado de E2 (evento de B) informado no check-in de E1 exibe `Ingresso inválido para este evento` (passo 11).
- [ ] **X-F06-F03-01** — Aresta F06→F03. (R09, R10) No check-in de E1: C1 (vitrine, `confirmed`) → `Entrada liberada`, e `GET /api/partner/tickets/{id}` desse ingresso passa a `checkedIn: true`; C1 de novo → `Ingresso já utilizado`; C2 (API, `declined`) → `Ingresso não confirmado`; `ZZZZZZZZ` → `Ingresso inválido para este evento`. O código de um ingresso confirmado comprado pela API também resulta em `Entrada liberada` (passo 10).
- [ ] **X-F06-F05-01** — Aresta F06→F05. (R10, R11) Após cancelar E3, C6 (antes confirmado, agora `refunded`) no check-in de E3 exibe `Evento cancelado`, ou a mensagem aparece no lugar do campo (passo 14).
- [ ] **X-F07-F02-01** — Aresta F07→F02. (R04, R05, R12) O painel está na página de gestão e Vagas disponíveis acompanha a edição de lotação: E1 com 2 ocupadas e lotação editada de 2 para 3 passa de 0 para 1 vaga disponível.
- [ ] **X-F07-F03-01** — Aresta F07→F03. (R03, R12) Painel conta compras da API com o preço vigente em cada compra: após o passo 9 (C1 e T3 a R$ 100,00, T4 a R$ 150,00), o painel de E1 mostra Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00 e Estornados 0; após as 30 compras simultâneas em E4 (lotação 5, R$ 10,00), em até 10 s mostra Confirmados 5 e Vagas disponíveis 0 (passo 15).
- [ ] **X-F07-F03-02** — Aresta F07→F03. (R05, R12) Uma compra pela API com `4000000000000003` aparece em Pendentes e reduz Vagas disponíveis enquanto o gateway não responde; uma com final `0002` deixa de contar em Pendentes e devolve a vaga após a recusa.
- [ ] **X-F07-F04-01** — Aresta F07→F04. (R12) Em evento novo de lotação 5 e R$ 20,00, uma compra na vitrine e uma pela API, ambas com `4000000000000001`, resultam, após a confirmação, em Confirmados 2, Vagas disponíveis 3 e Receita R$ 40,00 no painel.
- [ ] **X-F07-F05-01** — Aresta F07→F05. (R05, R11, R12) Após o cancelamento de E3 e a resposta tardia do gateway para T5, o painel de E3 mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1: o estorno não soma na receita (passo 14).
