# Implementation Plan: Painel

**Prerequisites:**
- F02 (eventos, `getSeats`, página de gestão, `loadOwnedEvent`), F03 (ingressos, compra, worker do gateway), F04 (compra na vitrine) e F05 (cancelamento) concluídas na main.
- Node 22, Docker; produto sobe com `./scripts/up.sh` e gates rodam com `./scripts/gates.sh`.
- Nenhuma variável de ambiente nova.

### Stage 1: Leitura do painel

**1. Serviço do painel** - Criar em `src/dashboard/` o serviço que devolve os 6 números de um evento a partir dos ingressos dos dois canais e do cálculo de vagas de F02, lidos no mesmo instante. Ver spec §3, §5 e §6.

**2. Formatação da Receita** - Criar a formatação de centavos para o texto em reais exigido pelo PRD (`R$ 350,00`). Ver spec §3.

### Stage 2: Painel na página de gestão

**3. Encaixe na rota de gestão** - Criar o middleware que anexa o painel à página de gestão e colocá-lo depois da verificação de dono de F02, inclusive nas re-renderizações da página após formulários com erro, sem alterar o comportamento 404 para evento de outro organizador. Ver spec §2 e §4.

**4. Partial do painel** - Criar o partial com os 6 rótulos e valores e incluí-lo na página de gestão com uma única linha, preservando os pontos de encaixe de F05 e F06. Ver spec §4 e §5.
