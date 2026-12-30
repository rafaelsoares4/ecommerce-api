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
