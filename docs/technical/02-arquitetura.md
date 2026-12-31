# Arquitetura

As regras obrigatórias estão no [ARCHITECTURE.md](../../ARCHITECTURE.md). Este documento explica como elas funcionam no código.

## Monólito modular

Um processo NestJS, com um módulo por contexto de negócio. A fronteira é o `*.module.ts`: um módulo usa outro só pelo que esse outro **exporta** (um service, uma porta) ou por eventos. Nunca importa repositório, entidade ou arquivo interno de outro módulo.

```mermaid
flowchart LR
  subgraph shared
    Authz[AuthzModule<br/>guards globais]
    Redis[RedisModule<br/>cliente + RateLimiter]
    DB[DatabaseModule<br/>PrismaService]
    Config[ConfigModule]
  end
  Auth[auth] -->|exporta AuthService| Customers[customers]
  Catalog[catalog] -->|exporta ProductsService| Cart[cart]
  Auth --> Redis
  Customers --> Redis
  Auth --> DB
  Customers --> DB
  Catalog --> DB
  Cart --> DB
  Inventory[inventory] -->|exporta StockReservations| Cart
  Inventory -->|exporta StockLevels| Catalog
  Cart -->|exporta CartService| Orders[orders]
  Customers -->|exporta AddressesService| Orders
  Shipping[shipping] -->|exporta ShippingService| Orders
  Inventory --> Orders
  Orders -->|exporta OrderLifecycle| Jobs[jobs]
  Orders -->|exporta OrderLifecycle e OrderQueries| Payments[payments]
  Payments -->|exporta PaymentSettlement| Jobs
  Payments --> DB
  Payments --> Redis
  Payments <-->|HTTP e webhook| Gateway[(gateway simulado)]
  Inventory --> Jobs
  Inventory --> DB
  Shipping --> DB
  Orders --> DB
  Cart --> Redis
  Orders --> Redis
```

- **Dono das tabelas.** Cada tabela tem um módulo dono, o único que grava nela. Outro módulo pode **ler** (o carrinho lê `customer_profiles` para saber se a conta é de cliente; customers lê `users` para mostrar o email), mas muda dados só pelo service exportado do dono. Exceção registrada: o cadastro cria `users` e `customer_profiles` numa escrita aninhada do auth, para ser atômico.
- **Tipos entre módulos.** Um tipo público vai reexportado no `*.module.ts` do dono (ex.: `VariantSnapshot` em `catalog.module.ts`) e é importado com `import type`.

## Os dois padrões de módulo

| Padrão | Quando | Módulos | Estrutura |
|---|---|---|---|
| Camadas | Cadastros e regras simples | catalog, customers, auth, cart, shipping | `controller` (HTTP) → `service` (regras e orquestração) → `repository` (Prisma); regras puras em `*-rules.ts`, testadas sem banco; `views` para o formato da resposta |
| Hexagonal | Regra de negócio rica | inventory, orders, payments | `domain/` (TypeScript puro), `application/` (casos de uso e portas), `infra/` (adaptadores) |

Um módulo escolhe um padrão e segue o modelo inteiro.

### Repositório com transação

Os repositórios em camadas seguem o mesmo molde (`addresses.repository.ts`, `products.repository.ts`, `cart.repository.ts`):

```ts
export class CartQueries {            // todas as consultas, sobre um cliente qualquer
  constructor(protected readonly db: PrismaService | Prisma.TransactionClient) {}
  ...
}

@Injectable()
export class CartRepository extends CartQueries {   // o injetável
  inTransaction<T>(work: (tx: CartQueries) => Promise<T>) {
    return this.prisma.$transaction((tx) => work(new CartQueries(tx)));
  }
}
```

O service chama `repository.inTransaction(async (tx) => ...)` e usa as mesmas consultas dentro da transação, sem conhecer o Prisma.

### Transação entre módulos

`Transactions` (`src/shared/database/transactions.ts`) implementa a porta `UnitOfWork`. `run(work)` abre uma `prisma.$transaction` e guarda o cliente da transação num `AsyncLocalStorage`; um `run` chamado lá dentro, por qualquer módulo, entra na mesma transação. O carrinho grava o item e o estoque grava a reserva assim, numa conexão só. Abrir uma segunda transação dentro da primeira prenderia duas conexões por requisição e esgotaria o pool com pedidos simultâneos.

## Ciclo de uma requisição

```mermaid
sequenceDiagram
  participant C as Cliente
  participant F as Fastify
  participant G as Guards globais
  participant P as Pipe Zod
  participant Ctl as Controller
  participant S as Service
  participant R as Repository
  C->>F: HTTP
  F->>F: parser JSON (64 KiB, só JSON, recusa __proto__)
  F->>G: JwtAuthGuard: lê Bearer, valida JWT, preenche request.principal
  G->>G: PermissionsGuard: @RequirePermissions / @Authenticated
  G->>P: AppValidationPipe valida body, query e params com o DTO
  P->>Ctl: DTO tipado + @CurrentPrincipal()
  Ctl->>S: userId do principal, nunca do corpo
  S->>R: consultas (transação quando precisa)
  S-->>Ctl: view
  Ctl-->>F: JSON
  F-->>C: hook onSend: headers de segurança + Cache-Control no-store
```

Onde cada peça mora:

| Etapa | Arquivo |
|---|---|
| Adaptador, limites e hooks | `src/shared/http/http-server.ts` (usado pelo `main.ts` e pelo e2e) |
| Autenticação | `src/shared/auth/jwt-auth.guard.ts` |
| Autorização | `src/shared/auth/permissions.guard.ts`, `permissions.ts` |
| Validação | `src/shared/http/validation.ts` (`createZodValidationPipe`) |
| Erros de negócio → HTTP | `src/shared/errors/application-error.filter.ts` |

## Autenticação e autorização

- **Dois guards globais** (`AuthzModule`), nesta ordem: `JwtAuthGuard` e `PermissionsGuard`.
- **Rotas**: sem decorator, pública; `@Authenticated()`, exige login (rotas `/me`); `@RequirePermissions('catalog:write')`, exige a permissão; `@IgnoreAccessToken()`, nem lê o header (só as rotas `/auth`, para um token vencido não atrapalhar a renovação).
- **Token inválido ou expirado** é 401 em qualquer rota, inclusive pública.
- **RBAC por permissões**: as rotas pedem permissões, e os papéis (`ADMIN`, `CUSTOMER`) são conjuntos delas, calculados no servidor a cada requisição. Hoje o cliente não tem permissão nenhuma: só usa rotas `@Authenticated()`.
- **Autorização por recurso** (o cliente ver só o que é dele) fica no service/repositório: toda consulta filtra pelo `userId` do principal, e recurso de outro responde 404.

## Erros

Os services lançam erros de aplicação, sem depender do Nest. O `ApplicationErrorFilter` traduz:

| Erro | HTTP |
|---|---|
| `DomainError` (regra violada) | 422 |
| `NotFoundError` | 404 |
| `ConflictError` (único repetido, via `uniqueViolation` do Prisma) | 409 |
| `UnauthorizedError` | 401 |
| `TooManyRequestsError` | 429 com `Retry-After` |
| Falha de validação do DTO | 400 com `issues` (caminho e mensagem por campo) |
| Corpo grande / tipo não JSON / JSON inválido | 413 / 415 / 400 (do Fastify) |
| Falta de permissão (`PermissionsGuard`) | 403 |
| `HttpException` do Nest (guards, `/health`) | o status dela (401, 403, 503) |
| Erro não tratado | 500 genérico (sem stack) |

## Configuração

`src/shared/config/env.ts` valida o ambiente com Zod na subida: `NODE_ENV`, `PORT`, `DATABASE_URL` (postgres), `REDIS_URL` (redis ou rediss), `JWT_SECRET` (≥ 32 caracteres e diferente do valor de exemplo do `.env.example`), `PAYMENT_GATEWAY_URL`, `PAYMENT_GATEWAY_API_KEY` e `PAYMENT_WEBHOOK_SECRETS` (mesma regra do segredo do JWT), as do armazenamento (`STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` e `IMAGES_PUBLIC_URL`; opcionais `STORAGE_REGION` e `STORAGE_BUCKET`), e `TRUSTED_PROXIES` (opcional; IPv4 ou faixas até /8, separados por vírgula). O resto do código lê por `ConfigService<Env, true>`, tipado.

Em produção, `PAYMENT_GATEWAY_URL`, `STORAGE_ENDPOINT` e `IMAGES_PUBLIC_URL` só são aceitos com https.

## Banco

- **Prisma 7 com driver adapter**: `PrismaService` estende o `PrismaClient` com `PrismaPg` (pool do `pg`), com timeouts de conexão, de statement e de transação ociosa.
- **Regras garantidas pelo banco**, além do código: `UNIQUE` (slug, SKU, combinação de opções, CPF, email), CHECK (preço ≥ 0, email minúsculo, quantidade do carrinho 1–10) e índice único parcial (um endereço padrão por cliente). Os CHECK e o índice parcial são escritos à mão nas migrações, porque o schema do Prisma não os expressa.
- **Concorrência**: quando uma regra depende de contar ou ler antes de gravar, a transação trava uma linha antes (`SELECT … FOR UPDATE` no produto ao publicar; `FOR NO KEY UPDATE` no perfil ao mexer em endereços; `INSERT … ON CONFLICT DO UPDATE` no carrinho; `FOR UPDATE` no saldo da variante ao reservar). A baixa de estoque é um UPDATE condicional (`on_hand + delta >= 0`), sem trava prévia.
- **Ids**: UUID v7 (`uuid(7)`), ordenados pelo tempo; a paginação por cursor usa o próprio id.
- **Datas**: `timestamptz(3)`.

## Redis

- Cliente único global (`REDIS`), com `commandTimeout` 1 s e `disconnectTimeout` 500 ms; no shutdown usa `quit()` se conectado e `disconnect()` se não.
- `RateLimiter`: janela fixa por chave `ratelimit:<nome>:<id>` (INCR + EXPIRE NX + TTL numa transação `MULTI`). **Falha fechado**: Redis fora do ar vira erro, não libera tentativas. O checkout tem 20 tentativas por hora por cliente.
- BullMQ (`modules/jobs`): conexão própria, sem `commandTimeout` e com `maxRetriesPerRequest: null`, fechada pelo módulo. O agendamento é refeito a cada conexão pronta.
- Limites em uso: login (10 por IP e 5 por email em 15 min), cadastro (10 por IP por hora), troca de CPF (5 por hora por cliente).

## Servidor HTTP

`createHttpAdapter()` e `configureHttpApp()` em `src/shared/http/http-server.ts`:

- `bodyLimit` 64 KiB, `requestTimeout` 120 s, `trustProxy` só para os endereços de `TRUSTED_PROXIES`; vazio, o IP dos limites é o do socket.
- `HTTP_APP_OPTIONS = { bodyParser: false }` e o parser de `text/plain` removido: só JSON entra. Imagem entra só na rota com `@RouteConfig(IMAGE_UPLOAD)`, como stream que o controller lê depois dos guards; numa resposta antes do fim do envio, o resto é descartado, ou a conexão fecha se passa de 10 MB.
- Hook `onSend`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer` e `Cache-Control: no-store` (se a rota não definir outro).
- CORS desligado (não há front de outra origem). HSTS e TLS ficam no proxy do futuro deploy.
