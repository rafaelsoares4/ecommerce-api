# Arquitetura

Monólito modular em NestJS. O sistema é um processo só, dividido em módulos com fronteiras explícitas, para que qualquer módulo possa virar um serviço separado sem reescrita (fase 2 do roteiro).

## Stack

| Camada | Escolha |
|---|---|
| Framework | NestJS 11 com Fastify |
| Linguagem | TypeScript 5.9, `strict` |
| Banco | PostgreSQL 17 via Prisma 7 (driver adapter `@prisma/adapter-pg`) |
| Cache e filas | Redis 8 (`ioredis`; BullMQ quando houver jobs) |
| Validação | Zod 4 (`nestjs-zod` no pipe global e no `.env`) |
| Testes | Jest; e2e com Testcontainers e supertest |

## Mapa de módulos

```
src/
  modules/
    catalog/      # produtos, categorias            → camadas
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
  catalog.controller.ts     # HTTP: rotas, DTOs Zod, status
  catalog.service.ts        # regras
  catalog.repository.ts     # Prisma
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

1. **Fase 1, núcleo:** este monólito, módulo a módulo (catálogo → clientes/auth → carrinho → estoque → pedidos → pagamentos simulados).
2. **Fase 2, primeiro serviço distribuído:** extrair pagamentos ou estoque para um serviço TypeScript separado, com RabbitMQ ou Kafka, outbox e saga.
3. **Fase 3, operar em escala:** Kubernetes local, OpenTelemetry e teste de carga com k6.
