# Registro de decisões

Cada entrada: data, decisão, contexto, alternativas consideradas e consequências. Decisão nova entra no fim, com o número seguinte; decisão revista ganha uma entrada nova que aponta para a antiga.

### D1. Monólito modular em NestJS (12/12/2026)
- **Decisão**: um processo NestJS com módulos de fronteira explícita.
- **Contexto**: projeto de estudo que quer chegar a serviços distribuídos (fase 2) sem começar por eles.
- **Alternativas**: microsserviços desde o início (custo operacional antes de haver domínio); Go (fica para um projeto futuro).
- **Consequências**: fronteiras por `exports` do módulo e dono por tabela; extrair um módulo depois é trocar a chamada ao service por uma mensagem.

### D2. Dois padrões de módulo: camadas e hexagonal (12/12)
- **Decisão**: camadas para cadastros (catálogo, clientes, auth, carrinho); hexagonal para estoque, pedidos e pagamentos.
- **Alternativas**: hexagonal em tudo (cerimônia demais para CRUD); camadas em tudo (regra rica misturada com Prisma).
- **Consequências**: proibido padrão misto; regras puras dos módulos em camadas ficam em `*-rules.ts`, testáveis sem banco.

### D3. Fastify em vez de Express (12/12)
- **Contexto**: desempenho e parser JSON mais seguro.
- **Consequências**: o adaptador do Nest tem diferenças (parser de formulário próprio, `trustProxy`); a configuração mora em `http-server.ts`.

### D4. Prisma 7 com driver adapter `pg` (12/12)
- **Alternativas**: TypeORM, Drizzle, SQL puro.
- **Consequências**: migrações versionadas; regras que o schema não expressa vão à mão no SQL; cuidado com `include` em transação (consultas paralelas no mesmo cliente pg) e com a doc do Prisma 8 no site.

### D5. Zod 4 em DTOs e no `.env` (12/12)
- **Alternativas**: class-validator.
- **Consequências**: `nestjs-zod` prende o projeto no Nest 11 (sem suporte ao 12).

### D6. Testes e2e com Testcontainers (12/12)
- **Decisão**: e2e contra Postgres e Redis reais, sem mocks de banco.
- **Consequências**: suítes mais lentas (containers por suíte), mas regras do banco (CHECK, travas, constraints) são testadas de verdade.

### D7. Variações com opções normalizadas (13/12, decisão do usuário)
- **Decisão**: tabelas de opções e valores, com cada variante apontando para um valor por opção.
- **Alternativas**: JSON livre de atributos na variante.
- **Consequências**: combinação única garantida pelo banco (`options_key`); filtros por opção ficam possíveis.

### D8. RBAC por permissões (13/12)
- **Decisão**: rotas pedem permissões; papéis são conjuntos delas, calculados no servidor.
- **Consequências**: papel novo não muda rota. O guard provisório de `x-api-key` do catálogo foi trocado pelo JWT no PR #2.

### D9. Agente Rev antes de cada commit (13/12, decisão do usuário)
- **Decisão**: revisor dedicado com base de conhecimento versionada (`docs/review/`), alimentada por resumos das docs oficiais por versão.
- **Consequências**: toda troca de versão atualiza o resumo correspondente; a ordem de autoridade é `node_modules` → doc oficial → ARCHITECTURE.md → guias.

### D10. Commits em inglês, código e docs em português (13/12, decisão do usuário)

### D11. JWT de acesso curto + refresh token opaco com rotação (14/12)
- **Decisão**: access token HS256 de 15 min, não revogável; refresh token opaco de 30 dias, guardado como hash, com rotação e revogação por família.
- **Alternativas**: sessão no servidor com cookie (não há front ainda); JWT longo com denylist.
- **Consequências aceitas**: uma conta desativada mantém acesso até o access token expirar (até 15 min).

### D12. Rate limit no Redis falhando fechado (14/12)
- **Decisão**: janela fixa por chave; Redis fora do ar derruba o login com erro em vez de liberar tentativas.
- **Consequências aceitas**: trava de login por email (5 em 15 min) permite a um atacante bloquear temporariamente o login de um email conhecido.

### D13. Admin só por script (14/12)
- **Decisão**: `npm run admin:create`; nenhuma rota cria usuário com papel vindo da entrada.

### D14. Node fixado na versão exata (14/12)
- **Contexto**: com `24` no `.nvmrc`, o CI rodava uma versão diferente da local.
- **Consequências**: `.nvmrc` = 24.22.3; atualizar o Node é uma mudança explícita.

### D15. Alvo de segurança: OWASP ASVS 5.0 nível 2 (18/12, pedido do usuário)
- **Contexto**: o projeto guarda dados pessoais e vai mover dinheiro; o usuário pediu critérios das docs oficiais.
- **Alternativas**: só o API Security Top 10 (diz onde falham, não o que verificar); L3 (custo alto para a fase atual).
- **Consequências**: checklists do Rev citam os IDs do ASVS; pendências de deploy registradas.

### D16. Servidor só JSON, com headers e limites compartilhados com o e2e (18/12)
- **Decisão**: `http-server.ts` com 64 KiB, `bodyParser: false`, sem parser de texto, headers de segurança e `no-store`.
- **Contexto**: o Rev mostrou que o adaptador do Nest aceitava formulário, contra o contrato documentado.

### D17. Carrinho com preço lido na hora (14/12 desenho, 18/12 implementação, decisão do usuário)
- **Decisão**: o item guarda só variante e quantidade; preço e disponibilidade vêm do catálogo a cada leitura; item indisponível fica marcado e fora do total.
- **Alternativas**: congelar o preço ao pôr no carrinho (o preço congela só no pedido).
- **Consequências**: o total do carrinho pode mudar entre leituras; o checkout recalcula e confere tudo de novo. Estoque fica para o módulo inventory.

### D18. Estoque reservado ao pôr no carrinho (18/12, decisão do usuário)
- **Decisão**: pôr ou mudar um item prende as unidades por 30 minutos, renovados a cada alteração do carrinho até 2 h seguidas; vencida, a reserva deixa de contar.
- **Alternativas**: reservar só no checkout (recomendada; carrinho abandonado não segura estoque); baixar só no pagamento (dois clientes podem pagar pela última unidade).
- **Consequências**: o cliente sabe na hora se há estoque; carrinho parado segura unidades por até 30 min; o checkout converte a reserva do carrinho na do pedido. Contra robôs que renovam sem parar (achado da revisão, corrigido em 18/12 por decisão do usuário): teto de 2 h, que tirar e pôr o item não zera (o início vale até 30 min depois do fim da reserva, e passado o teto o cliente espera esses 30 min), e limite de 100 alterações do carrinho por cliente a cada 10 min, no Redis (falha fechado). Um robô com várias contas ainda disputa a unidade quando a reserva vence; detecção de automação fica para antes do deploy.

### D19. O cliente vê a situação do estoque, não a quantidade (18/12, decisão do usuário)
- **Decisão**: `IN_STOCK`, `LOW_STOCK` (até 3) ou `OUT_OF_STOCK`; a mensagem da 422 não diz quantas restam.
- **Consequências**: a vitrine não expõe o estoque; o admin vê os números na rota de gestão. Limite: tentando quantidades de 1 a 10 no carrinho, um cliente descobre o disponível exato até 10 unidades (acima disso, só que há 10 ou mais).

### D20. Transação compartilhada entre módulos com AsyncLocalStorage (18/12)
- **Decisão**: `Transactions.run` entra na transação em curso; os repositórios que participam leem `transactions.client` a cada consulta.
- **Contexto**: carrinho e estoque precisam gravar juntos. Duas transações aninhadas prenderiam duas conexões por requisição e esgotariam o pool (já visto num teste de mutação do carrinho).
- **Alternativas**: compensar a reserva se o carrinho falhar (janela de inconsistência); passar o cliente Prisma entre módulos (vaza infraestrutura).
- **Consequências**: a ordem das travas é sempre carrinho, saldo, reserva e item, também para tirar e esvaziar (um deadlock entre PUT e DELETE do mesmo item mostrou isso na revisão).

### D21. Histórico de estoque só de inclusão, garantido no banco (18/12)
- **Decisão**: `stock_movements` com trigger que recusa UPDATE e DELETE; corrigir é lançar outro ajuste.
- **Consequências**: a soma dos movimentos sempre explica o saldo; o expurgo futuro de histórico antigo terá de passar pela migração do trigger.

### D22. Frete por UF, com padrão e frete grátis (30/12, decisão do usuário)
- **Decisão**: valor por UF numa tabela que o admin edita; UF sem valor paga o padrão; acima de um subtotal, grátis.
- **Alternativas**: valor único; cálculo por transportadora.
- **Consequências**: funciona sem integração externa; peso e volume não entram na conta.

### D23. O pedido confere o total que o cliente viu (30/12)
- **Decisão**: `POST /me/orders` recebe `expectedTotalCents` e `Idempotency-Key`; diferença é 409, repetição devolve o mesmo pedido.
- **Alternativas**: cobrar o preço atual em silêncio; congelar o preço no carrinho.
- **Consequências**: ninguém paga um valor que não viu, e reenviar por falha de rede não duplica a compra.

### D24. 30 minutos para pagar, cancelamento até o envio (30/12, decisão do usuário)
- **Decisão**: o pedido segura o estoque por 30 min e vence sozinho. Pago e não enviado, ainda pode ser cancelado, com reembolso pendente.
- **Consequências**: pagamento que chega depois do prazo é recusado e precisa ser devolvido pelo módulo de pagamentos.

### D25. BullMQ direto, com o Postgres como fonte da verdade (30/12)
- **Decisão**: a fila só guarda o agendamento; o job procura no banco o que venceu.
- **Alternativas**: um job com atraso por pedido (perder o Redis perderia o vencimento); `@nestjs/bullmq` (mais uma dependência para dois jobs); `setInterval` (roda em toda instância).
- **Consequências**: o cancelamento pode atrasar até 1 min, mas o estoque já fica livre no instante do prazo.

### D26. O webhook avisa, o gateway decide (31/12)
- **Decisão**: o aviso assinado só adianta a consulta da cobrança no gateway; confirmar ou devolver depende do que essa consulta responde.
- **Alternativas**: confiar no conteúdo do aviso (menos uma chamada, mas a ordem e a repetição passam a importar); uma fila de eventos à parte da conciliação (dois caminhos para o mesmo efeito).
- **Consequências**: aviso repetido, atrasado ou perdido dá no mesmo resultado, porque a consulta periódica acompanha o prazo do pedido; a confirmação leva até 5 s com o aviso e até 2 min sem ele.

### D27. Gateway simulado como outro programa (31/12, decisão do usuário)
- **Decisão**: `src/gateway-simulator` roda à parte, e a API fala com ele por HTTP. Ele atrasa, falha, repete e perde avisos sob comando.
- **Alternativas**: um adaptador dentro da API, que não exercita rede nem webhook.
- **Consequências**: trocar por um gateway real é trocar `infra/http-payment-gateway.ts` e o formato da assinatura. O contrato fica escrito dos dois lados.

### D28. Pix primeiro, com reembolso automático e total (31/12, decisão do usuário)
- **Decisão**: uma cobrança Pix por pedido. Pedido pago e cancelado, ou dinheiro que chega tarde, é devolvido inteiro sem ação da equipe. Valor diferente do cobrado vai para análise.
- **Alternativas**: reembolso com aprovação do admin; Pix e cartão juntos.
- **Consequências**: cartão vai exigir mais de uma tentativa por pedido, e o `order_id` único passa a valer só para a cobrança ativa.

### D29. Fotos num armazenamento compatível com S3, refeitas pela API (31/12)
- **Decisão**: a API recebe o arquivo no corpo da requisição, refaz em WebP e grava num bucket de leitura pública. Em desenvolvimento e nos testes, o servidor é o Versity Gateway (Apache 2.0).
- **Alternativas**: envio direto do navegador ao bucket com URL assinada (a API não veria o conteúdo antes de publicar); formulário `multipart` (mais uma dependência para um arquivo por vez); fotos no Postgres (cada foto da vitrine passaria pela API e pelo banco); MinIO (repositório arquivado em 2026); RustFS, SeaweedFS e Garage (mais do que o ambiente local precisa).
- **Consequências**: trocar por S3, R2 ou outro serviço é trocar variáveis de ambiente, desde que ele aceite leitura pública por arquivo ou tenha uma CDN na frente. A conversão usa CPU da API; se o volume crescer, vira job. Um arquivo pode sobrar sem dono se a API cair entre gravar o arquivo e a linha: ocupa espaço, mas não aparece na loja.

### D30. Produtos de exemplo por script, pelos casos de uso (31/12)
- **Decisão**: `npm run db:seed` cria os produtos pelos mesmos services das rotas de gestão, publica por último e só aceita banco local. A entrada de estoque é assinada pelo admin ativo mais antigo.
- **Alternativas**: SQL ou Prisma direto nas tabelas (pularia as regras do catálogo e o histórico de estoque); uma transação só por produto (o catálogo abre a própria, e o estoque não entraria nela).
- **Consequências**: uma queda no meio deixa um rascunho, fora da vitrine, que a execução seguinte completa. O script não distingue esse rascunho de um produto de exemplo que o admin despublicou: os dois são publicados.
