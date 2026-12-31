# Visão geral e stack

## O projeto

API de e-commerce escrita como projeto de estudo, com qualidade de produção como meta: catálogo com variações, contas de cliente com autenticação, carrinho, estoque, frete, pedidos e pagamentos por Pix com um gateway simulado. É um **monólito modular** em NestJS: um processo só, dividido em módulos com fronteiras explícitas, para que um módulo possa virar serviço separado sem reescrita.

### Roteiro

| Fase | Conteúdo | Estado |
|---|---|---|
| 1. Núcleo | catálogo → clientes e auth → carrinho → estoque → pedidos → pagamentos simulados | pronto (pagamentos só com Pix; cartão a seguir) |
| 2. Primeiro serviço distribuído | extrair pagamentos ou estoque para um serviço separado, com RabbitMQ ou Kafka, outbox e saga | não iniciada |
| 3. Operar em escala | Kubernetes local, OpenTelemetry, teste de carga com k6 | não iniciada |

### Histórico

| Quando | O quê | Onde |
|---|---|---|
| 12/12/2026 | Decisões de stack e do roteiro | ARCHITECTURE.md |
| 13/12 | Esqueleto (Nest, Fastify, Prisma, Redis, Zod) | `9472e9b` |
| 13/12 | Catálogo, RBAC, agente Rev e CI | PR #1 |
| 14/12 | Auth (JWT + refresh token), perfis e endereços | PR #2 |
| 14/12 | Manutenção: Node fixado, open handle do Jest, aviso de depreciação do pg | PR #3 |
| 18/12 | Base de segurança ASVS 5.0 nível 2, endurecimento HTTP, carrinho, docs técnicas | PR #4 |
| 18/12 | Estoque (primeiro módulo hexagonal) com reserva no carrinho | PR #5 |
| 30/12 | Frete por UF, pedidos e jobs com BullMQ | PR #6 |
| 31/12 | Pagamentos: Pix, webhook, conciliação e reembolso | PR #8 |
| 31/12 | Limite de login, IP real do cliente e fotos de produto | `feat/storefront-readiness` |

## Estrutura de pastas

```
src/
  main.ts                  # bootstrap: adaptador Fastify, hooks HTTP, shutdown hooks
  app.module.ts            # módulos, pipe de validação e filtro de erros globais
  modules/
    health/                # GET /health (Postgres e Redis)
    auth/                  # contas, senhas, tokens, login, refresh, logout
    customers/             # perfil (/me), endereços, gestão de clientes pelo admin
    catalog/               # categorias, produtos, variantes, fotos, vitrine e gestão
    cart/                  # carrinho do cliente
    inventory/             # estoque (hexagonal): saldo, movimentos, reservas
    shipping/              # frete por UF
    orders/                # pedidos (hexagonal): checkout, ciclo do pedido
    payments/              # pagamentos (hexagonal): Pix, webhook, conciliação, reembolso
    jobs/                  # agendamento com BullMQ
  shared/
    auth/                  # guards globais, permissões, decorators, access token
    cache/                 # cliente Redis e rate limiter
    config/                # validação do .env (Zod)
    database/              # PrismaService, transação compartilhada e erros do Prisma
    errors/                # erros de aplicação e o filtro que os converte em HTTP
    http/                  # adaptador e hooks do servidor, pipe Zod, DTOs de parâmetro
    money/                 # Money (centavos inteiros)
  gateway-simulator/       # gateway de pagamento simulado: outro programa
  cli/create-admin.ts      # única forma de criar um admin
  cli/setup-storage.ts     # prepara o bucket das fotos
  cli/seed-catalog.ts      # produtos de exemplo (dados em cli/seed/)
  generated/prisma/        # cliente gerado pelo Prisma (fora do git)
prisma/
  schema.prisma            # modelos de persistência
  migrations/              # SQL versionado (algumas com trechos escritos à mão)
test/
  *.e2e-spec.ts            # e2e com Postgres e Redis reais (Testcontainers)
  support/test-app.ts      # sobe containers, migra e inicia a aplicação inteira
docs/
  review/                  # base de conhecimento do Rev (guias + resumos de docs oficiais)
  technical/               # esta documentação
  agents/                  # agentes que apoiam o projeto: uso e material de estudo
  product/                 # decisões de produto que a Iris lê
agents/                    # a Iris no terminal: pacote separado, fora da API
.claude/agents/            # papéis do Rev e da Iris
.claude/skills/iris-*/     # métodos da Iris
.github/workflows/ci.yml   # CI
```

## Stack

Versões do `package-lock.json` em 18/12/2026.

### Runtime e framework

| Tecnologia | Versão | Papel | Por que / armadilhas |
|---|---|---|---|
| Node.js | 24.22.3 (npm 11.19.1) | Runtime | Fixado no `.nvmrc` e em `engines` para CI e máquina local rodarem a mesma versão. O `engines` só avisa: sem `nvm use`, roda o Node do PATH. |
| TypeScript | 5.9.3 | Linguagem | `strict`, módulos `nodenext`, saída **CommonJS** (isso impede pacotes só ESM, ver `@nestjs/jwt`). |
| NestJS | 11.2.12 | Framework | Injeção de dependência, módulos, guards, pipes e filtros. Fica no **11** porque o `nestjs-zod` não suporta o 12; a doc em docs.nestjs.com já é do 12. |
| Fastify | 5.12.9 (via `@nestjs/platform-fastify`) | Servidor HTTP | Mais rápido que Express e com parser JSON que recusa `__proto__`. O adaptador do Nest acrescenta um parser de formulário: a aplicação sobe com `bodyParser: false`. |

### Dados

| Tecnologia | Versão | Papel | Por que / armadilhas |
|---|---|---|---|
| PostgreSQL | 17 (`postgres:17-alpine`) | Banco principal | Transações, `FOR UPDATE`, CHECK e índices parciais, que o projeto usa para garantir regras no banco. |
| Prisma ORM | 7.10.1 | Acesso a dados e migrações | Gerador `prisma-client` (saída em `src/generated/prisma`, CJS) com **driver adapter** `@prisma/adapter-pg`. As páginas sem `/v7/` em prisma.io já são do Prisma 8. Em transação, `include` com relações irmãs dispara consultas paralelas no mesmo cliente pg (aviso de depreciação do pg 8.23): dentro de `$transaction`, ler só o necessário. |
| pg | 8.23.1 | Driver | Configurado com `connectionTimeoutMillis` 5 s, `statement_timeout` 10 s e `idle_in_transaction_session_timeout` 15 s. |
| Redis | 8 (`redis:8-alpine`) | Rate limit (e futuramente cache e filas) | Contadores de janela fixa. |
| ioredis | 5.11.1 | Cliente Redis | `commandTimeout` 1 s e `disconnectTimeout` 500 ms (o padrão de 2 s segurava o processo no shutdown). Manutenção do ioredis é *best-effort*; o README dele recomenda `node-redis` para projetos novos. |
| sharp | 0.35.6 | Conversão das fotos | Refaz cada foto em WebP. Só os leitores de JPEG, PNG e WebP ficam ligados no processo. |
| @aws-sdk/client-s3 | 3.1200 | Armazenamento das fotos | Serve para S3 e compatíveis. Checksum só quando exigido, e prazos definidos: o padrão espera sem limite. |
| Versity Gateway | 1.12.0 (`versity/versitygw`) | Servidor S3 local e dos testes | Apache 2.0, sobre uma pasta comum. O MinIO teve o repositório arquivado. |

### Validação, segurança e config

| Tecnologia | Versão | Papel | Notas |
|---|---|---|---|
| Zod | 4.6.7 | Schemas | DTOs (via `nestjs-zod` 5.6.0) e `.env`. Corpos de auth, customers e carrinho com `z.strictObject` (campo extra é 400); os DTOs do catálogo usam `z.object`, que descarta o campo extra em silêncio. |
| @nestjs/config + dotenv | 4.0.4 / 18.0.10 | Configuração | `.env` validado na subida (`src/shared/config/env.ts`); a aplicação não sobe com variável inválida. |
| @nestjs/jwt + jsonwebtoken | 11.0.2 / 9.0.3 | Access token (JWT HS256) | O `@nestjs/jwt` 12 é só ESM e não carrega no projeto. O jsonwebtoken não exige `exp`: o schema das claims exige. |
| @node-rs/argon2 | 2.2.2 | Hash de senha | argon2id, m=19 MiB, t=2, p=1 (mínimo da OWASP), formato PHC. |

### Testes e qualidade

| Tecnologia | Versão | Papel |
|---|---|---|
| Jest + ts-jest | 30.5.2 / 29.4.15 | Unitários (`src/**/*.spec.ts`) e e2e |
| Testcontainers | 12.2.2 | Postgres e Redis reais nos e2e |
| supertest | 7.3.2 | Requisições HTTP nos e2e |
| ESLint + typescript-eslint | 9.39.5 / 8.75.0 | Lint |
| Prettier | 3.10.2 | Formatação de `src` e `test` |

### Infraestrutura local

- **Docker via Colima.** `docker-compose.yml` sobe Postgres (porta 5433) e Redis (6380), só em `127.0.0.1`.
- E2E: `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock npm run test:e2e`.
- **Nunca** `npx jest` direto nos e2e: o script `test:e2e` roda com `--experimental-vm-modules` e `--throw-deprecation`; sem a primeira flag, o setup quebra.

### Scripts principais

| Script | O que faz |
|---|---|
| `npm run start:dev` | API em modo watch |
| `npm run db:up` / `db:down` | Sobe e derruba o Postgres e o Redis locais |
| `npm run prisma:migrate` | `prisma migrate dev` |
| `npm run gateway` | Gateway de pagamento simulado, em `127.0.0.1` |
| `npm run storage:setup` | Cria o bucket das fotos |
| `npm run admin:create` | Cria um admin (não existe rota HTTP para isso) |
| `npm run db:seed` | Categorias, produtos e estoque de exemplo, só em banco local |
| `npm run typecheck`, `lint`, `test`, `test:e2e` | Verificações (as mesmas do CI) |
