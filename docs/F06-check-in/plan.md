# Plano de implementação: Check-in

**Pré-requisitos:**
- F01 (sessão, `requireOrganizer`, helper de transação em `src/db.js`), F02 (tabelas `events`/`tickets`, `loadOwnedEvent`, `views/organizer/manage.ejs`), F03 (compra pela API e `GET /api/partner/tickets/{id}`) e F05 (cancelamento) implementados.
- Node 22, Docker; nenhuma dependência nova.
- Nenhuma variável de ambiente nova.

### Etapa 1: Regra do check-in

**1. Serviço do check-in** - Criar o serviço que recebe o evento e o código digitado e devolve um dos cinco resultados de R10 na ordem da lista, marcando o check-in só quando a entrada é liberada. A avaliação roda numa transação que trava o evento, conforme a seção 3 da spec.

**2. Mensagens** - Criar o mapa de resultado para os textos exatos da interface listados na seção 4 da spec.

### Etapa 2: Página de gestão

**3. Rota do formulário** - Criar o router do check-in protegido pela verificação de organizador e de dono do evento, chamando o serviço e devolvendo a página de gestão com o resultado pelo padrão descrito na seção 5 da spec. Registrar o router na montagem do app.

**4. Seção de check-in na página de gestão** - Criar o partial com o campo "Código do ingresso", o botão e a mensagem do último resultado acima do campo, e incluí-lo na página de gestão, mantendo o campo disponível também em evento cancelado.
