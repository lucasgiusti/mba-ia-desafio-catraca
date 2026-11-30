# Implementation Plan: Vendas, gateway e API de parceiros

**Prerequisites:**
- F01 e F02 implementadas: app Node 22/Express rodando via `./scripts/up.sh`, migrações `001` e `002` aplicadas, tabela `tickets` vazia, `src/events/seats.js` com `getSeats`, helper de transação em `src/db.js`
- Variáveis já declaradas no compose por F01: `PARTNER_API_KEY` (padrão `catraca-parceiro-2026`) e `GATEWAY_DELAY_SCALE` (padrão `1`; `compose.test.yaml` usa valor reduzido)
- Nenhuma dependência npm nova

### Stage 1: Gateway simulado e modelo

**1. Migração do gateway** - Criar a migração que acrescenta aos ingressos o resultado decidido pelo gateway e o instante de efetivação, com o índice que atende o worker. Ver spec, Seção 6.

**2. Gateway simulado** - Implementar o módulo puro que, a partir do final do cartão, decide aprovação ou recusa e o atraso dentro da faixa efetiva, aplicando a escala configurada. Ver spec, Seções 3 e 4.

### Stage 2: Serviço de compra

**3. Erro tipado de compra** - Criar o erro de domínio com os três códigos de recusa compartilhados pela API de parceiros e, depois, pela vitrine.

**4. Serviço de compra com lock do evento** - Implementar `purchaseTicket`: validação do cartão fora da transação e, dentro dela, lock da linha do evento, verificação de estado e de vagas, geração de código único e gravação do ingresso pendente com o preço vigente e a decisão do gateway. Ver spec, Seção 3 ("Como R07 é garantida") e Seção 5.

**5. Leitura de ingresso** - Implementar a consulta de um ingresso por id no formato usado pela API de parceiros e pelas features consumidoras.

### Stage 3: Worker do gateway

**6. Worker de resolução** - Implementar a resolução periódica dos ingressos pendentes vencidos, restrita a ingressos ainda pendentes, com início e parada controláveis. Ver spec, Seção 6.

**7. Ciclo de vida no servidor** - Iniciar o worker depois da migração e da seed e pará-lo no encerramento do processo, antes de fechar o pool.

### Stage 4: API de parceiros

**8. Autenticação e serialização** - Implementar o middleware da chave de parceiro e os formatadores de evento, ingresso e data no formato fixo do contrato. Ver spec, Seção 5.

**9. Rotas de parceiros e montagem** - Implementar as três rotas com a ordem de erros do brief e montá-las no app sob `/api/partner`; registrar no AGENTS.md a regra do lock de vagas e o uso restrito da escala do gateway.
