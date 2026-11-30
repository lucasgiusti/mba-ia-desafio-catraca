# Implementation Plan: Compra na vitrine e Meus ingressos

**Prerequisites:**
- F01 (sessão, `requireParticipant`, cabeçalho com "Meus ingressos"), F02 (vitrine `GET /`, `getSeats`, tabela `tickets`) e F03 (`purchaseTicket`, worker do gateway) integrados na main.
- Node 22, Express 4, EJS, `pg`, `cookie-session`, `supertest` (já no `package.json` de F01).
- Nenhuma variável de ambiente nova; vale o `compose.yaml` padrão (`GATEWAY_DELAY_SCALE=1` no produto).

### Stage 1: Oferta de compra na vitrine

**1. Decisão da oferta e rótulos** - Criar o módulo que decide, para cada evento da vitrine, se o usuário vê o formulário, o link de entrada, o aviso de esgotado ou nada, e o mapa de rótulos de status em pt-BR. Ver spec, seção 4.

**2. Partial e integração com a vitrine de F02** - Criar o partial da oferta e incluí-lo no bloco de cada evento da vitrine, junto com a área de mensagem de erro; a rota da vitrine passa a anexar as vagas disponíveis e a oferta calculada. Ver spec, seções 4 e 5.

### Stage 2: Compra e Meus ingressos

**3. Rota de compra** - Criar a rota de envio do formulário que exige participante, chama o serviço de compra de F03 com o canal da vitrine e a conta logada, redireciona para "Meus ingressos" no sucesso e re-renderiza a vitrine com a mensagem certa em cada erro. Ver spec, seção 5.

**4. Página Meus ingressos** - Criar a consulta dos ingressos da conta logada e a página que os lista com evento, status e código, redirecionando para a entrada quando não há sessão. Ver spec, seções 5 e 6.

**5. Registro no app** - Registrar o router da feature na montagem do Express sem alterar rotas de outras features. Ver spec, seção 2.
