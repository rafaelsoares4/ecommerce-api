# Arquitetura

Monólito modular em NestJS. O sistema é um processo só, dividido em módulos com fronteiras explícitas, para que qualquer módulo possa virar um serviço separado sem reescrita (fase 2 do roteiro).

## Stack

| Camada | Escolha |
|---|---|
| Framework | NestJS 11 com Fastify |
| Linguagem | TypeScript 5.9, `strict` |
| Banco | PostgreSQL 17 via Prisma 7 (driver adapter `@prisma/adapter-pg`) |
| Cache e filas | Redis 8 (`ioredis`; BullMQ quando houver jobs) |
| Validação | Zod 4 (`nestjs-zod` nos DTOs e no pipe global; Zod puro no `.env`) |
| Testes | Jest; e2e com Testcontainers e supertest |

## Mapa de módulos

```
src/
  modules/
    catalog/      # categorias, produtos, variantes → camadas (regras puras em catalog-rules.ts)
    customers/    # clientes, endereços             → camadas
    auth/         # login, tokens                   → camadas
    cart/         # carrinho                        → camadas
    inventory/    # estoque e reservas              → hexagonal
    orders/       # checkout e ciclo do pedido      → hexagonal
    payments/     # gateway, webhooks               → hexagonal
    health/       # GET /health
  shared/         # config, banco, Redis, Money, erros, eventos
  generated/      # cliente do Prisma (gerado, fora do git)
```

## Dois padrões, e só dois

**Módulo em camadas**, para cadastros e regras simples:

```
catalog/
  catalog.module.ts
  slug.ts                    # regras e utilitários compartilhados entre os recursos
  products/                  # um recurso por pasta quando o módulo tem vários
    catalog-rules.ts         # regras puras do recurso, testadas sem banco
    products.controller.ts   # HTTP: rotas, DTOs Zod, status
    products.service.ts      # regras e orquestração
    products.repository.ts   # Prisma
    products.views.ts        # visões de resposta (pública e admin)
    products.types.ts        # tipos do módulo (sem tipos do Prisma para fora do repositório)
    dto/
```

**Módulo hexagonal**, onde a regra de negócio é rica:

```
orders/
  orders.module.ts
  domain/          # entidades, value objects, regras. TypeScript puro.
  application/     # casos de uso (PlaceOrder, CancelOrder) e portas (interfaces)
  infra/           # adaptadores: controller HTTP, repositório Prisma, cliente do gateway
```

Um módulo novo escolhe um dos dois e segue o modelo por inteiro. Nada de padrão misto.

## Regras

1. **Fronteira entre módulos.** Um módulo só usa outro pelo que esse outro exporta no seu `*.module.ts` (um service ou uma porta), ou por eventos. Nunca importa repositório, entidade ou arquivo interno de outro módulo.
2. **Domínio isolado.** `domain/` não importa `@nestjs/*`, Prisma nem nada de `infra/`. Os tipos gerados pelo Prisma ficam na infraestrutura; repositórios convertem com mappers.
3. **Casos de uso dependem de portas.** `application/` declara interfaces (`OrderRepository`, `PaymentGateway`, `UnitOfWork`); `infra/` as implementa; o `*.module.ts` liga uma à outra.
4. **Transações.** Um caso de uso que grava em mais de um agregado usa a porta `UnitOfWork`, implementada sobre `prisma.$transaction`.
5. **Validação na borda.** Toda entrada HTTP passa por um DTO Zod (`createZodDto`). Dentro do domínio, invariantes são garantidas pelas próprias entidades.
6. **Config tipada.** Variáveis de ambiente só entram por `src/shared/config/env.ts`; a aplicação não sobe se alguma estiver inválida.

## Autorização (RBAC por permissões)

As rotas exigem **permissões**, nunca papéis: `@RequirePermissions('catalog:write')`. Os papéis são conjuntos de permissões, em `src/shared/auth/permissions.ts`; criar um papel novo não muda nenhuma rota.

Dois guards globais, nesta ordem:

1. **Autenticação** identifica quem pediu e preenche `request.principal`. Hoje é o `ApiKeyAuthGuard`, **provisório**: o header `x-api-key` com a `ADMIN_API_KEY` dá as permissões do papel `admin`. Quando o módulo de auth existir, ele dá lugar a um guard que lê o usuário do JWT, sem mudar nenhuma rota.
2. **Autorização** (`PermissionsGuard`) confere as permissões contra as da rota: 401 para quem não se identificou, 403 para quem não tem a permissão. Rota sem `@RequirePermissions` é pública. Credencial **inválida** é recusada com 401 em qualquer rota, inclusive nas públicas: quem manda uma chave errada é avisado em vez de seguir como anônimo.

O RBAC não cobre **autorização por recurso** (um cliente ver só os próprios pedidos): isso é conferido no caso de uso, respondendo 404 quando o recurso não é de quem pediu.

## Catálogo

- **Produto** é o que aparece na vitrine; **variante** é o que se vende (SKU, preço, estoque). Todo produto tem ao menos uma variante; produto sem variação tem uma variante sem opções. Estoque, carrinho e pedidos sempre usam `variantId`.
- **Opções normalizadas**: o produto declara opções (Cor, Tamanho) e valores; cada variante aponta para um valor de cada opção. `options_key` + `@@unique([productId, optionsKey])` impede combinação repetida.
- **Status do produto** é uma máquina de estados (`catalog-rules.ts`): `publish` (DRAFT→ACTIVE), `unpublish`, `archive`, `restore`. Produto ativo precisa de ao menos uma variante ativa.
- **Concorrência**: operações que dependem da contagem de variantes ativas (publicar, arquivar variante) travam a linha do produto (`SELECT … FOR UPDATE`) dentro da transação.
- **Nada se apaga**: produtos e variantes são arquivados, porque pedidos apontam para eles.
- **Erros**: regra violada → 422; slug, SKU ou combinação repetidos → 409 (pela constraint única do banco); entrada inválida → 400 com a lista de campos.

## Regras de domínio que valem para todo o projeto

- **Dinheiro em centavos inteiros** (`Money`), nunca `float`.
- **Preço congelado no item do pedido.** Alterar o produto não muda pedidos já feitos.
- **Estoque sem venda acima do disponível.** Baixa condicional atômica: `updateMany({ where: { id, stock: { gte: n } }, data: { stock: { decrement: n } } })` e `count === 0` = sem estoque. `$queryRaw ... FOR UPDATE` só quando for preciso ler e travar antes de decidir.
- **Idempotência.** `Idempotency-Key` no checkout; webhooks do gateway deduplicados pelo id do evento.
- **Pedido como máquina de estados**: `pending → paid → shipped → delivered`, mais `canceled` e `refunded`, com transições validadas no domínio.
- **Eventos assíncronos via outbox** (quando existirem): o evento é gravado na mesma transação da mudança e publicado depois.

## Testes

| Camada | Onde | Ferramenta |
|---|---|---|
| Domínio e serviços | `src/**/*.spec.ts`, ao lado do código | Jest, sem banco |
| Integração e e2e | `test/**/*.e2e-spec.ts` | Jest + Testcontainers (Postgres e Redis reais) + supertest |

Feature nova entra com teste. Bug em fluxo importante entra com um teste que reproduz a falha.

## Roteiro

1. **Fase 1, núcleo:** este monólito, módulo a módulo (catálogo ✓ → clientes/auth → carrinho → estoque → pedidos → pagamentos simulados).
2. **Fase 2, primeiro serviço distribuído:** extrair pagamentos ou estoque para um serviço TypeScript separado, com RabbitMQ ou Kafka, outbox e saga.
3. **Fase 3, operar em escala:** Kubernetes local, OpenTelemetry e teste de carga com k6.
