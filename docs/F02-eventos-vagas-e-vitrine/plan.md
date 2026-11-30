# Plano de implementação: Eventos, vagas e vitrine

**Pré-requisitos:**
- F01 implementada: compose com PostgreSQL 16, `src/migrate.js`, `src/db.js`, sessão, `requireOrganizer`, layout com cabeçalho e seed com os organizadores A e B e o participante.
- Node 22 e dependências do esqueleto (express, ejs, pg, cookie-session, supertest); nenhuma dependência nova.
- Nenhuma variável de ambiente nova.

### Etapa 1: Dados e regra de vagas

**1. Migração de eventos e ingressos** - Criar a migração que adiciona as tabelas de eventos e de ingressos (esta vazia), com restrições e índices descritos na spec (Seção 6).

**2. Cálculo de vagas** - Implementar o módulo de vagas com a função única de ocupadas e disponíveis e a listagem de eventos à venda com vagas, para uso desta feature e das seguintes (spec, Seção 5).

**3. Repositório de eventos** - Implementar o acesso a eventos: inserir, listar por organizador, buscar do dono (com e sem lock), atualizar e publicar (spec, Seção 4).

### Etapa 2: Área de organizador

**4. Validação e formatação** - Implementar a validação do formulário de evento com as mensagens da spec e os formatadores de preço, data e estado em pt-BR.

**5. Middleware de dono** - Implementar `loadOwnedEvent`, que responde 404 sem dados para evento inexistente ou de outro organizador, e a página de não encontrado.

**6. Lista e criação** - Implementar a lista dos próprios eventos em `/organizador` e o fluxo de novo evento, que grava em rascunho e leva à página de gestão.

**7. Página de gestão, edição e publicação** - Implementar a página de gestão com os dados, o formulário de edição (com a verificação de lotação sob lock) e o botão "Publicar" só em rascunho, deixando os três encaixes vazios para cancelamento, check-in e painel.

### Etapa 3: Vitrine

**8. Vitrine pública** - Implementar `/` sem login listando os eventos publicados com nome, data e hora, local e preço, num cartão por evento preparado para receber o formulário de compra de F04.

**9. Montagem e documentação** - Registrar as rotas no app, substituindo o placeholder de `/organizador` de F01 se existir, e atualizar o mapa de artefatos do AGENTS.md com a pasta desta feature.
