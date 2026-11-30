# Plano de implementação: Cancelamento

**Pré-requisitos:**
- F01, F02 e F03 implementadas: sessão e `requireOrganizer`, `loadOwnedEvent`, página de gestão `views/organizer/manage.ejs`, rotas de edição e publicação, serviço de compra com lock do evento e worker do gateway com guarda `status='pending'`.
- Node 22 e Docker. O produto sobe com `./scripts/up.sh` e os testes rodam com `./scripts/gates.sh`.
- Variáveis já cobertas pelos defaults do compose (`DATABASE_URL`, `SESSION_SECRET`, `PARTNER_API_KEY`, `GATEWAY_DELAY_SCALE`). A feature não cria variável nova.
- Não mexer em vitrine, compra pela vitrine nem "Meus ingressos" (escopo de F04, na mesma wave).

### Etapa 1: Serviço e rota de cancelamento

**1. Serviço de cancelamento** - Criar o serviço que, numa única transação com o evento travado, verifica que o evento está publicado, marca-o como cancelado e encerra os ingressos (confirmados viram estornados, pendentes viram cancelados). Os erros de estado são tipados conforme a spec, seção 4.

**2. Rota de cancelamento** - Criar o router da área de organizador com o POST de cancelamento, protegido pelos middlewares de organizador e de dono do evento. Ele redireciona para a página de gestão no sucesso e re-renderiza a página com a mensagem nos erros (spec, seção 5). Registrar o router na montagem do Express.

### Etapa 2: Irreversibilidade e página de gestão

**3. Guarda nas rotas de edição e publicação** - Fazer as rotas de edição e publicação de F02 rejeitarem evento cancelado com a mensagem do PRD, sem gravar nada. A verificação acontece sob o mesmo lock do evento usado na edição.

**4. Botão e estado na página de gestão** - Criar o partial com o botão "Cancelar evento" e incluí-lo na página de gestão só para evento publicado. Em evento cancelado, a página mostra o estado Cancelado e esconde o formulário de edição e o botão "Publicar", mas mantém os pontos de encaixe de check-in e painel.
