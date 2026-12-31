# Módulos e modelo de dados

A lista completa de rotas está no [README](../../README.md#rotas). Aqui, o que cada módulo faz por dentro.

## health

`GET /health`, público. Consulta o Postgres (`SELECT 1`) e o Redis (`PING`): 200 com `{ status: 'ok', checks }` ou 503 apontando o que caiu.

## auth (camadas)

**Dono de**: `users`, `refresh_tokens`.

| Rota | Comportamento |
|---|---|
| `POST /auth/register` | Cria `users` (papel `CUSTOMER`) e `customer_profiles` numa escrita aninhada; devolve os tokens (201). 10 cadastros por IP por hora. |
| `POST /auth/login` | Email + senha → access token e refresh token. Mesma resposta (401) para email inexistente, senha errada e conta desativada; o hash roda mesmo sem usuário (tempo parecido). 10 tentativas por IP e 5 por email em 15 min. |
| `POST /auth/refresh` | Troca o refresh token por um par novo (rotação). |
| `POST /auth/logout` | Revoga a família do refresh token (204). |

- **Senha**: 8 a 128 caracteres, sem regra de composição; argon2id (m=19 MiB, t=2, p=1) em formato PHC.
- **Email**: normalizado (trim + minúsculas) no DTO e garantido por CHECK no banco.
- **Access token**: JWT HS256, 15 min, claims `sub`, `role`, `typ: 'access'`, `iss`, `aud`, `exp` (obrigatório no schema). A verificação fixa `algorithms: ['HS256']`, `iss` e `aud`. Não é revogável: expira.
- **Refresh token**: 32 bytes aleatórios (opaco), guardado só como SHA-256, válido 30 dias a partir do login.
  - A rotação usa `updateMany` condicional (só troca um token ainda válido).
  - Reusar um token já trocado revoga a **família** inteira (indício de roubo).
  - Logout revoga a família; desativar a conta revoga todas.
- **Admin**: só por `npm run admin:create` (`src/cli/create-admin.ts`), nunca por HTTP.
- **Exporta** `AuthService` (customers usa para desativar a conta).

## customers (camadas)

**Dono de**: `customer_profiles`, `addresses`.

| Rota | Comportamento |
|---|---|
| `GET/PATCH /me` | Conta e perfil: nome (1–120), telefone, CPF. CPF validado pelos dígitos verificadores, guardado só com dígitos, único; no máximo 5 trocas por hora. |
| `GET/POST /me/addresses`, `PATCH/DELETE /me/addresses/:id` | Até 10 endereços; no máximo um padrão (o primeiro vira padrão). Endereço de outro cliente responde 404. |
| `GET /admin/customers`, `GET /admin/customers/:id` | Lista paginada sem CPF e telefone (LGPD); o detalhe traz. Exige `customers:read`. |
| `PATCH /admin/customers/:id/status` | `ACTIVE` ou `DISABLED`; desativar revoga as sessões. Exige `customers:read` e `customers:write`. |

- As escritas de endereço travam o perfil (`FOR NO KEY UPDATE`), para o teto e o padrão único valerem com pedidos simultâneos; o índice único parcial `addresses_one_default_per_user` garante o padrão também no banco.
- O 409 de CPF repetido tem rate limit para não virar oráculo de "essa pessoa é cliente".

## catalog (camadas)

**Dono de**: `categories`, `products`, `product_options`, `option_values`, `product_variants`, `variant_option_values`, `product_images`.

- **Produto × variante**: produto é o que aparece na vitrine; variante é o que se vende (SKU, preço). Todo produto tem ao menos uma variante; sem variação, uma variante sem opções.
- **Opções normalizadas**: até 3 opções por produto (ex.: Cor, Tamanho), até 50 valores cada, até 100 variantes. Cada variante aponta para um valor de cada opção; `options_key` ("Cor=Azul|Tamanho=M") com `@@unique([productId, optionsKey])` impede combinação repetida.
- **Máquina de estados** (`catalog-rules.ts`): `publish` (DRAFT→ACTIVE), `unpublish`, `archive`, `restore`. Produto ativo precisa de ao menos uma variante ativa; publicar e arquivar variante travam o produto (`FOR UPDATE`).
- **Nada se apaga**: produtos e variantes são arquivados, porque pedidos e carrinhos apontam para eles.
- **Vitrine** (`GET /products`, `/products/:slug`, `/categories`): só produtos ativos com variante ativa; lista com o menor preço; paginação por cursor (até 50). Categoria-pai lista os produtos das subcategorias.
- **Gestão** (`/admin/*`, `catalog:write`): inclui rascunhos e arquivados.
- **Fotos** (`images/`): até 10 por produto, com texto alternativo obrigatório e, se for o caso, o valor de opção que mostram (Cor = Azul). A primeira é a capa. A vitrine esconde a foto de um valor que nenhuma variante ativa usa. Endereço do arquivo: `products/<produto>/<foto>.webp`, que nunca muda de conteúdo (cache de um ano).
  - **Envio**: guards → leitura (10 MB) → conferência do produto → `sharp` (WebP, lado maior até 2.000 px, sem metadados) → armazenamento → transação que trava o produto, conta as fotos de novo e grava. Se a regra recusa, o arquivo é apagado; se o banco falha, ele fica e vai para o log, porque a linha pode ter sido gravada.
  - **Exclusão**: a linha sai primeiro, o arquivo depois. Se o armazenamento falhar, o arquivo que sobrou fica registrado no log.
- **Preço**: centavos inteiros (`Money`), 0 a 100.000.000; CHECK `price_cents >= 0`.
- **Erros**: regra violada 422; slug, SKU ou combinação repetidos 409 (pela constraint única); entrada inválida 400.
- **Exporta** `ProductsService`, com `getVariantSnapshots(ids)` para outros módulos: SKU, preço, nome e slug do produto, opções e `purchasable` (variante ativa de produto ativo).

## cart (camadas)

**Dono de**: `carts`, `cart_items`.

| Rota | Comportamento |
|---|---|
| `GET /me/cart` | Carrinho com preços atuais do catálogo; vazio se não existe. |
| `PUT /me/cart/items/:variantId` | Corpo `{ quantity }` (1–10, nada mais). Define a quantidade (idempotente) e reserva o estoque por 30 min, renovados até 2 h seguidas (tirar e pôr não zera; passado o teto, 422 por 30 min). Variante indisponível ou sem estoque: 422. Mais de 100 alterações em 10 min: 429 (sem Redis, o PUT falha). |
| `DELETE /me/cart/items/:variantId` | 204; 404 se o item não está lá. |
| `DELETE /me/cart` | Esvazia (204 sempre). |

- **Um carrinho por cliente**, criado no primeiro item. Conta sem perfil de cliente (admin): o `PUT` responde 404; as leituras veem carrinho vazio.
- **Preço sempre do servidor**: o item guarda só variante e quantidade; o total é calculado em `buildCartView` (`cart-rules.ts`) com `Money`.
- **Indisponível** (variante arquivada, produto despublicado): o item fica, com `available: false`, sem preço e fora do subtotal; a resposta traz `hasUnavailableItems`. Só pode ser removido.
- **Mesma resposta 422** para variante inexistente, arquivada ou de rascunho: o `PUT` não revela rascunhos.
- **Limites**: 1–10 unidades (DTO e CHECK `cart_items_quantity_check`) e até 50 itens diferentes.
- **Concorrência**: `lockOrCreate` faz `INSERT INTO carts … SELECT … FROM customer_profiles … ON CONFLICT (user_id) DO UPDATE … RETURNING`: cria o carrinho, confere o perfil e trava a linha numa ida ao banco. A contagem de itens vem depois, na mesma transação. Há e2e com 20 pedidos simultâneos para 10 vagas (sem a trava, entram de 12 a 15).
- **Reserva de estoque** na mesma transação do item (`StockReservations.hold`, dono `cart:<userId>`). Cada item traz `reserved` e `reservedUntil`; a resposta traz `hasUnreservedItems`. Tirar o item ou esvaziar solta a reserva.

## inventory (hexagonal)

**Dono de**: `inventory_levels`, `stock_movements`, `stock_reservations`.

| Rota | Comportamento |
|---|---|
| `GET /admin/inventory/:variantId` | Físico, reservado no prazo, disponível, situação e os 20 últimos movimentos. Variante sem saldo: tudo 0. Exige `inventory:read`. |
| `POST /admin/inventory/:variantId/movements` | `{ type: RECEIPT \| ADJUSTMENT, quantity, reason }`. Entrada de 1 a 100.000; ajuste de −100.000 a 100.000, nunca 0; motivo de 1 a 200 caracteres. Ajuste que deixaria o físico negativo: 422. Exige `inventory:read` e `inventory:write`. |

- **Camadas do hexágono**: `domain/stock.ts` (StockLevel, situação, limites, prazo), `application/` (`StockLevels`, `StockReservations` e as portas), `infra/` (repositório Prisma, controller, DTO). O módulo liga as portas: `INVENTORY_REPOSITORY` → `PrismaInventoryRepository`, `UNIT_OF_WORK` → `Transactions`, `CLOCK` → relógio do sistema.
- **Disponível = físico − reservas no prazo.** Reserva vencida ou solta não conta, mesmo antes de ser apagada; a linha fica 30 min depois do fim, para o teto de 2 h valer a quem tira e põe o item, e `releaseExpired()` apaga depois disso (job a cada 10 min).
- **Reservar** trava o saldo (`FOR UPDATE`), soma as reservas dos outros donos e grava se couber. Diminuir sempre pode; aumentar exige caber no físico de agora. Tirar e esvaziar também travam o carrinho primeiro: sem isso, um PUT e um DELETE do mesmo item fechavam deadlock (há e2e). Há e2e que segura os carrinhos de 30 clientes e solta todos de uma vez contra 3 unidades: só 3 passam (sem a trava, passam 10).
- **Movimentos** só de inclusão (trigger), com autor e saldo final; a soma dos `delta` fecha com o físico (e2e com 15 baixas simultâneas para 10 unidades).
- **Vitrine**: `StockLevels.statusOf` devolve `IN_STOCK`, `LOW_STOCK` (até 3) ou `OUT_OF_STOCK`, nunca a quantidade.

## shipping (camadas)

**Dono de**: `shipping_rates`.

- `ShippingService.quote(uf, subtotal)`: grátis a partir de `SHIPPING_FREE_ABOVE_CENTS`; senão o valor da UF; sem linha, `SHIPPING_DEFAULT_CENTS`. UF com valor 0 é frete zero, não o padrão.
- O admin lê a tabela com os dois valores da configuração, e define ou tira o valor de uma UF.

## orders (hexagonal)

**Dono de**: `orders`, `order_items`, `order_status_changes`.

| Rota | Comportamento |
|---|---|
| `GET /me/checkout?addressId=` | Carrinho com frete e total. Não grava. |
| `POST /me/orders` | `Idempotency-Key` e `{ addressId, expectedTotalCents }`. 201 com o pedido (o mesmo, se a chave se repete); 409 se o carrinho ou o total mudou; 422 com carrinho vazio, item indisponível, sem estoque ou 3 pedidos aguardando pagamento. |
| `POST /me/orders/:id/cancel` | Até o envio. Antes de pagar, solta a reserva; depois, devolve ao físico e marca `refundPending`. |
| `GET /me/orders`, `GET /me/orders/:id` | Só os próprios; o de outro é 404. |
| `GET /admin/orders`, `GET /admin/orders/:id` | Lista por status, sem endereço; o detalhe traz endereço e autor de cada mudança. |
| `POST /admin/orders/:id/{ship,deliver,cancel}` | Mudanças de status pela equipe. |

- **`Checkout.place`**: calcula preço e frete, abre a transação, trava o carrinho, confere a chave de novo, confere itens e total, grava o pedido, passa a reserva e esvazia o carrinho.
- **`OrderLifecycle`**: `confirmPayment`, `cancelOwn`, `cancelByAdmin`, `ship`, `deliver` e `cancelExpired`. Todas travam a linha do pedido antes de ler o status.

## payments (hexagonal)

**Dono de**: `payments`, `payment_events`.

| Rota | Comportamento |
|---|---|
| `POST /me/orders/:id/payment` | Pix com o total do pedido. Repetir devolve o mesmo (200). 404 se o pedido é de outro; 422 fora do prazo ou já pago; 503 com o gateway fora do ar (tentar de novo não cobra duas vezes); 429 acima de 20 em 10 min. |
| `GET /me/orders/:id/payment` | Situação, valor, datas e, enquanto dá para pagar, o código. 404 sem cobrança. |
| `GET /admin/payments` | Lista por status, sem o código Pix. Exige `payments:read`. |
| `POST /webhooks/payments` | Headers `webhook-id`, `webhook-timestamp` e `webhook-signature` (`v1,<base64>`). 401 sem assinatura válida; 400 fora do formato; 200 depois de gravar, também para repetido. |

- **`PaymentSettlement.run`** é uma rodada do job: abre o reembolso dos pedidos pagos que foram cancelados e consulta no gateway as cobranças com `next_check_at` vencido. O webhook só põe `next_check_at` em agora.
- **Nada de aviso perdido**: ao encerrar uma cobrança vencida, a consulta seguinte só é apagada se ninguém a mudou desde a leitura.
- **Pagamento recusado** (prazo, cancelamento, estoque): a transação da confirmação é desfeita inteira, e outra marca `REFUND_PENDING`.
- **Cliente do gateway** (`http-payment-gateway.ts`): prazo de 5 s, sem seguir redirecionamento, resposta validada com Zod. O log traz método, caminho e status, nunca corpo ou chave.

## jobs

`MaintenanceJobs` agenda na fila `maintenance`: `cancel-expired-orders` (1 min, até 100 pedidos por vez), `delete-ended-reservations` (10 min) e `settle-payments` (5 s). Falha de um pedido não segura os outros e aparece no log.

## Modelo de dados

```mermaid
erDiagram
  categories ||--o{ categories : "parent"
  categories ||--o{ products : ""
  products ||--o{ product_options : ""
  product_options ||--o{ option_values : ""
  products ||--o{ product_images : ""
  option_values ||--o{ product_images : ""
  products ||--o{ product_variants : ""
  product_variants ||--o{ variant_option_values : ""
  option_values ||--o{ variant_option_values : ""
  users ||--o| customer_profiles : ""
  users ||--o{ addresses : ""
  users ||--o{ refresh_tokens : ""
  users ||--o| carts : ""
  carts ||--o{ cart_items : ""
  product_variants ||--o{ cart_items : ""
  product_variants ||--o| inventory_levels : ""
  inventory_levels ||--o{ stock_movements : ""
  inventory_levels ||--o{ stock_reservations : ""
  users ||--o{ stock_movements : "autor"
  users ||--o{ orders : ""
  orders ||--o{ order_items : ""
  product_variants ||--o{ order_items : ""
  orders ||--o{ order_status_changes : ""
  users ||--o{ order_status_changes : "autor"
  orders ||--o| payments : ""
  payments ||--o{ payment_events : ""
```

O diagrama completo, com colunas, chaves e as regras escritas à mão, está em [schema.dbml](schema.dbml) (abre no [dbdiagram.io](https://dbdiagram.io/d)) e na seção Banco do `index.html`.

| Tabela | Chave | Regras no banco |
|---|---|---|
| `categories` | `id` (UUID v7) | `slug` único; pai com `RESTRICT` |
| `products` | `id` | `slug` único; índices `(status, id)` e `category_id` |
| `product_variants` | `id` | `sku` único; `(product_id, options_key)` único; CHECK `price_cents >= 0` |
| `product_images` | `id` | CHECK `position >= 0`, lados maiores que 0 e `alt` preenchido; índices `(product_id, position)` e `option_value_id`; FKs com `RESTRICT` |
| `users` | `id` | `email` único; CHECK email minúsculo e sem espaços nas pontas |
| `refresh_tokens` | `id` | `token_hash` único; índices `user_id`, `family_id` |
| `customer_profiles` | `user_id` | `document` (CPF) único |
| `addresses` | `id` | índice único parcial: um `is_default` por `user_id` |
| `carts` | `user_id` | FK para `users` |
| `cart_items` | `(user_id, variant_id)` | CHECK `quantity BETWEEN 1 AND 10`; FK para variante com `RESTRICT` |
| `inventory_levels` | `variant_id` | CHECK `on_hand >= 0` |
| `stock_movements` | `id` | CHECK do sinal por tipo (entrada e devolução somam, venda subtrai, ajuste não é 0); CHECK `on_hand_after >= 0`; trigger recusa UPDATE e DELETE |
| `stock_reservations` | `(holder, variant_id)` | CHECK `quantity > 0`; CHECK `expires_at <= held_since + 2 h`; índices `(variant_id, expires_at)` e `expires_at` |
| `shipping_rates` | `state` | CHECK UF com duas maiúsculas; CHECK `price_cents >= 0` |
| `orders` | `id` | `(user_id, idempotency_key)` único; CHECK total = subtotal + frete; CHECK `paid_at`, `cancel_reason` e `refunded_at` coerentes com o status |
| `order_items` | `(order_id, variant_id)` | CHECK `quantity > 0` e `unit_price_cents >= 0`; FKs com `RESTRICT` |
| `order_status_changes` | `id` | trigger recusa UPDATE e DELETE |
| `payments` | `id` | `order_id` e `gateway_charge_id` únicos; CHECK `amount_cents > 0`; CHECK `paid_at`, `refund_reason` e `refunded_at` coerentes com o status; índices `next_check_at` e `(status, id)`; em `orders`, índice parcial dos reembolsos pendentes |
| `payment_events` | `id` (do gateway) | a chave recusa o evento repetido |

### Migrações

| Migração | Conteúdo |
|---|---|
| `20261213221534_catalog` | Catálogo |
| `20261213221551_variant_price_check` | CHECK do preço (à mão) |
| `20261213225710_timestamptz` | Datas para `timestamptz(3)` |
| `20261214021139_identity` | Usuários, tokens, perfis, endereços; CHECK do email e índice parcial do endereço padrão (à mão) |
| `20261218193430_cart` | Carrinho; CHECK da quantidade (à mão) |
| `20261218204503_inventory` | Estoque; CHECKs e trigger do histórico só de inclusão (à mão) |
| `20261218220713_reservation_hold_cap` | `held_since` e CHECK do teto de 2 h da reserva (à mão) |
| `20261230175904_order_movement_types` | Tipos `SALE` e `RETURN` (sozinhos: o Postgres não usa valor novo de enum na transação que o cria) |
| `20261230175905_orders` | Frete e pedidos; CHECKs e trigger (à mão) |
| `20261231120000_payments` | Cobranças, eventos e `orders.refunded_at`; CHECKs e índice parcial (à mão) |
| `20261231170000_product_images` | Fotos de produto; CHECKs (à mão) |

Migração nova sai de `npm run prisma:migrate -- --create-only --name <nome>`; regra que o schema não expressa (CHECK, índice parcial) é acrescentada à mão no SQL, com um comentário e um e2e que tenta violar a regra.
