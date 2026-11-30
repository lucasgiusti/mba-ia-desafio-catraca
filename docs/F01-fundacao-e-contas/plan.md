# Implementation Plan: Fundação e contas

**Prerequisites:**
- Docker com Compose v2 (suporte a `name:` no arquivo e a `up --wait`), Git, curl.
- Node.js 22 LTS só para gerar o `package-lock.json` localmente (o produto roda em contêiner).
- Nenhum arquivo de ambiente: todas as variáveis (`DATABASE_URL`, `SESSION_SECRET`, `PARTNER_API_KEY`, `GATEWAY_DELAY_SCALE`, `PORT`) têm default no compose (spec, Seção 3, premissa 11).
- Dependências: express 4, ejs, pg, cookie-session; supertest como dependência de desenvolvimento.

### Stage 1: Esqueleto e ambiente

**1. Manifesto e imagem** - Criar o manifesto do projeto (ESM, Node 22, dependências mínimas e scripts de start, migrate, seed, check e test), o lock de dependências, o `.dockerignore` e o `Dockerfile` único usado pelo produto e pelos gates.

**2. Configuração e acesso ao banco** - Criar o módulo de configuração como única leitura do ambiente, o módulo de banco com pool e helper de transação e o gerador de IDs com prefixo, conforme a spec, Seção 4.

**3. Compose do produto e scripts de subir e derrubar** - Criar o `compose.yaml` com os serviços de banco e aplicação, healthchecks, volume nomeado e porta publicada só da aplicação, e os scripts executáveis de subir e derrubar na pasta `scripts/`.

### Stage 2: Banco, seed e processo

**4. Runner de migrações e migração de contas** - Implementar o runner idempotente de migrações versionadas e a migração `001_users.sql` com a tabela de contas.

**5. Seed idempotente** - Implementar a seed das três contas (organizadora A, organizador B e participante) que pode ser executada de novo sem erro nem duplicação, também invocável isoladamente.

**6. Entrypoint e aplicação Express** - Criar o `server.js` que migra, semeia, sobe o HTTP e inicia as tarefas de fundo registradas, com encerramento limpo, e o `app.js` exportável com sessão em cookie, parsers, healthcheck, páginas de erro e os pontos de montagem das features seguintes.

### Stage 3: Contas e acesso

**7. Senha e contas** - Implementar o hash e a verificação de senha e as funções de conta (normalização e validação de e-mail, validação do cadastro, criação de participante, busca por e-mail).

**8. Cadastro, entrada e saída** - Implementar as rotas e views de `/cadastro`, `/entrar` e `POST /sair`, com as mensagens e os redirecionamentos por papel da spec, Seção 5.

**9. Layout e middlewares de acesso** - Criar os partials de cabeçalho e rodapé com a navegação por sessão e papel, os middlewares de organizador e participante, a proteção por prefixo da área de organizador e as páginas provisórias de vitrine, área do organizador e "Meus ingressos".

### Stage 4: Gates e documentação do harness

**10. Ambiente isolado dos gates** - Criar o `compose.test.yaml` e o script de gates que sobe o banco efêmero, roda a checagem de sintaxe e a suíte automatizada no contêiner, devolve o código de saída e sempre derruba o projeto de gates, junto com os helpers compartilhados de banco e sessão que as features seguintes reutilizam.

**11. AGENTS.md e CLAUDE.md** - Escrever o `AGENTS.md` da raiz com os comandos, as convenções do esqueleto técnico, as regras R01 a R13 e o mapa dos artefatos, e o `CLAUDE.md` apontando para ele.

**12. README mínimo** - Escrever o README com as seções de como rodar, endereços e credenciais da seed e da chave de parceiro, deixando as demais seções para o fim do projeto.
