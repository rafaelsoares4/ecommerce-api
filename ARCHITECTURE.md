# Arquitetura

Monólito modular em NestJS. O sistema é um processo só, dividido em módulos com fronteiras explícitas, para que qualquer módulo possa virar um serviço separado sem reescrita (fase 2 do roteiro).

## Stack

| Camada | Escolha |
|---|---|
| Framework | NestJS 11 com Fastify |
| Linguagem | TypeScript 5.9, `strict` |
| Banco | PostgreSQL 17 via Prisma 7 (driver adapter `@prisma/adapter-pg`) |
| Cache e filas | Redis 8 (`ioredis`; jobs com BullMQ 6) |
| Fotos | `sharp` 0.35 (conversão) e armazenamento compatível com S3 (`@aws-sdk/client-s3`) |
| Validação | Zod 4 (`nestjs-zod` nos DTOs e no pipe global; Zod puro no `.env`) |
| Testes | Jest; e2e com Testcontainers e supertest |

## Mapa de módulos

```
src/
  modules/
    catalog/      # categorias, produtos, variantes, fotos → camadas (regras puras em *-rules.ts)
    customers/    # perfil, endereços, gestão       → camadas
    auth/         # contas, senhas, sessões         → camadas
    cart/         # carrinho                        → camadas
    inventory/    # estoque e reservas              → hexagonal
    orders/       # checkout e ciclo do pedido      → hexagonal
    shipping/     # frete por UF                    → camadas
    jobs/         # agendamento (BullMQ), sem regra → chama casos de uso
    payments/     # gateway, webhooks               → hexagonal
    health/       # GET /health
  gateway-simulator/  # gateway de pagamento de mentira: outro programa (dev e testes)
  shared/         # config, banco, Redis (e rate limit), auth (guards, JWT), erros, http
  cli/            # scripts de operação (criar admin, preparar o armazenamento, produtos de exemplo)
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

1. **Fronteira entre módulos.** Um módulo só usa outro pelo que esse outro exporta no seu `*.module.ts` (um service ou uma porta), ou por eventos. Nunca importa repositório, entidade ou arquivo interno de outro módulo. O que dois módulos usam (ex.: `IdParamDto`) mora em `shared/`.
   - **Dono das tabelas.** Cada tabela tem um módulo dono, o único que grava nela. Outro módulo pode **ler** pela relação do Prisma (ex.: customers lê `users` para exibir o email), mas muda os dados só pelo service exportado do dono (ex.: desativar a conta é `AuthService.setUserStatus`). Exceção registrada: o cadastro cria `users` e `customer_profiles` numa escrita aninhada do auth, para ser atômico.
2. **Domínio isolado.** `domain/` não importa `@nestjs/*`, Prisma nem nada de `infra/`. Os tipos gerados pelo Prisma ficam na infraestrutura; repositórios convertem com mappers.
3. **Casos de uso dependem de portas.** `application/` declara interfaces (`OrderRepository`, `PaymentGateway`, `UnitOfWork`); `infra/` as implementa; o `*.module.ts` liga uma à outra.
4. **Transações.** Um caso de uso que grava em mais de um agregado usa a porta `UnitOfWork`, implementada por `Transactions` (`src/shared/database/transactions.ts`) sobre `prisma.$transaction`. Quem chama `run` dentro de uma transação aberta entra nela (AsyncLocalStorage): é assim que o carrinho e o estoque gravam juntos, numa conexão só. Repositório que participa lê `transactions.client` a cada consulta.
5. **Validação na borda.** Toda entrada HTTP passa por um DTO Zod (`createZodDto`). Dentro do domínio, invariantes são garantidas pelas próprias entidades.
6. **Config tipada.** Variáveis de ambiente só entram por `src/shared/config/env.ts`; a aplicação não sobe se alguma estiver inválida.

## Autorização (RBAC por permissões)

As rotas exigem **permissões**, nunca papéis: `@RequirePermissions('catalog:write')`. Os papéis são conjuntos de permissões, em `src/shared/auth/permissions.ts`; criar um papel novo não muda nenhuma rota.

Dois guards globais, nesta ordem:

1. **Autenticação** (`JwtAuthGuard`) lê o `Authorization: Bearer <access token>` e preenche `request.principal` com o usuário, o papel e as permissões do papel. As permissões são calculadas no servidor a cada requisição, não vêm no token.
2. **Autorização** (`PermissionsGuard`) confere as permissões contra as da rota: 401 para quem não se identificou, 403 para quem não tem a permissão. Rota com `@Authenticated()` só exige login (as rotas `/me`). Rota sem nenhum dos dois é pública. Token **inválido ou expirado** é recusado com 401 em qualquer rota, inclusive nas públicas: o cliente sabe que precisa renovar em vez de seguir como anônimo. Exceção: as rotas `/auth` (`@IgnoreAccessToken()`) nem leem o header, para um token vencido não impedir a renovação.

O dono de um recurso sai sempre do `@CurrentPrincipal()`, nunca do corpo ou da query.

O RBAC não cobre **autorização por recurso** (um cliente ver só os próprios pedidos): isso é conferido no caso de uso, respondendo 404 quando o recurso não é de quem pediu.

## Identidade (auth e customers)

- **Contas** (`users`, do módulo auth): email normalizado (trim + minúsculas, com CHECK no banco), senha em **argon2id** (m=19 MiB, t=2, p=1), papel `ADMIN` ou `CUSTOMER`, status `ACTIVE` ou `DISABLED`. Admin só é criado pelo script `npm run admin:create`, nunca por HTTP.
- **Access token**: JWT HS256 de 15 min com `sub`, `role`, `typ: 'access'`, `iss`, `aud` e `exp`; a verificação fixa o algoritmo. Não é revogado: expira.
- **Refresh token**: opaco, 256 bits, guardado só o SHA-256, vale 30 dias desde o login. Cada uso troca por um novo (rotação, `UPDATE` condicional); usar um token já trocado revoga a **família** (a sessão daquele login), o que derruba quem roubou e quem perdeu. Logout revoga a família; desativar a conta revoga todas.
- **Login**: mesma resposta (401) para email inexistente, senha errada e conta desativada, e o hash roda mesmo sem usuário. Rate limit no Redis (janela fixa, falha fechado): 10 tentativas por IP e 5 por email em 15 min (o login certo zera só o contador do email); 10 cadastros por IP por hora. Passou do limite: 429 com `Retry-After`.
- **IP do cliente**: sem `TRUSTED_PROXIES` (padrão), é o do socket, e o `X-Forwarded-For` é ignorado. Atrás de proxy, listar ali **cada salto** entre o cliente e a API, como o proxy com TLS e o servidor do front (IPv4 ou faixa de /8 a /32); se faltar um, todos os clientes dividem o IP dele. Quem está na lista precisa **acrescentar** o IP de quem conectou no fim do `X-Forwarded-For`, nunca só repassar o que recebeu, ou o cliente escolhe o próprio IP. No IPv6, agrupar por /64 quando houver deploy real.
- **Pendência**: `refresh_tokens` cresce a cada renovação e nada apaga as linhas expiradas ou revogadas; falta um job de limpeza em `modules/jobs`.
- **Perfil e endereços** (`customer_profiles` e `addresses`, do módulo customers): CPF com dígitos verificadores, único, com no máximo 5 alterações por hora (o 409 de CPF repetido não pode virar oráculo de quem é cliente); até 10 endereços, no máximo um padrão (índice único parcial). As escritas de endereço travam o perfil (`FOR NO KEY UPDATE`) para o teto e o padrão valerem com pedidos simultâneos. Endereço de outro cliente responde 404.
- **Gestão**: a lista do admin não traz CPF nem telefone (LGPD); o detalhe traz.

## Catálogo

- **Produto** é o que aparece na vitrine; **variante** é o que se vende (SKU, preço, estoque). Todo produto tem ao menos uma variante; produto sem variação tem uma variante sem opções. Estoque, carrinho e pedidos sempre usam `variantId`.
- **Opções normalizadas**: o produto declara opções (Cor, Tamanho) e valores; cada variante aponta para um valor de cada opção. `options_key` + `@@unique([productId, optionsKey])` impede combinação repetida.
- **Status do produto** é uma máquina de estados (`catalog-rules.ts`): `publish` (DRAFT→ACTIVE), `unpublish`, `archive`, `restore`. Produto ativo precisa de ao menos uma variante ativa.
- **Concorrência**: operações que dependem da contagem de variantes ativas (publicar, arquivar variante) travam a linha do produto (`SELECT … FOR UPDATE`) dentro da transação.
- **Nada se apaga**: produtos e variantes são arquivados, porque pedidos apontam para eles.
- **Erros**: regra violada → 422; slug, SKU ou combinação repetidos → 409 (pela constraint única do banco); entrada inválida → 400 com a lista de campos.
- **Fotos**: até 10 por produto, com texto alternativo obrigatório (até 200 caracteres) e, se for o caso, o valor de opção que mostram. A primeira da ordem é a capa. A vitrine esconde a foto de um valor que nenhuma variante ativa usa. Produto arquivado não recebe foto nova.

## Carrinho

- **Um carrinho por cliente** (`carts`, chave = `user_id`), criado no primeiro item. Conta sem perfil de cliente (admin) não tem carrinho: o `PUT` responde 404, e as leituras veem um carrinho vazio.
- **O item guarda só a variante e a quantidade.** Nome, SKU, preço e disponibilidade vêm do catálogo na leitura (`ProductsService.getVariantSnapshots`), e o subtotal é calculado no servidor com `Money`. O cliente nunca manda preço: o corpo do `PUT` aceita só `quantity` (campo extra → 400).
- **Limites** (regras de validação e de negócio, ASVS 2.1.1 e 2.1.3): quantidade de 1 a 10 por item (DTO e CHECK no banco), até 50 itens diferentes. Os limites estão em `cart-rules.ts`.
- **Disponível** = variante ativa de produto publicado. Variante inexistente, arquivada ou de produto em rascunho responde 422 com a mesma mensagem (sem revelar rascunhos). Item que deixa de estar à venda continua no carrinho, marcado `available: false`, sem preço e fora do total (`hasUnavailableItems`); só pode ser removido. O estoque é do módulo inventory.
- **Concorrência**: cada escrita cria ou trava a linha do carrinho (`INSERT … ON CONFLICT DO UPDATE`, que trava a linha) antes de contar os itens, então o teto de 50 vale com pedidos simultâneos (há e2e com 20 pedidos para 10 vagas).
- **Reserva de estoque** (decisão do usuário, 18/12): pôr ou mudar um item prende as unidades no estoque por 30 minutos, na mesma transação do item (sem estoque: 422 e nada muda). Cada alteração do carrinho renova o prazo, até 2 h seguidas desde o início da reserva (`held_since`, repetido num CHECK); só ler não renova. Tirar e pôr o item, ou reservar de novo menos de 30 min depois de a reserva acabar, continua a mesma reserva; passado o teto, o cliente espera 30 min (422). Reserva vencida deixa de contar e o item aparece com `reserved: false` (`hasUnreservedItems`); um novo `PUT` tenta reservar de novo. Tirar o item ou esvaziar solta a reserva na hora (a linha fica até a limpeza, para o teto valer).
- **Rotas**: `GET /me/cart`, `PUT /me/cart/items/:variantId` (idempotente: define a quantidade), `DELETE /me/cart/items/:variantId` (404 se não está lá), `DELETE /me/cart` (204 sempre).

## Estoque

- **Módulo hexagonal** (`inventory/`): `domain/stock.ts` (regras puras), `application/` (casos de uso `StockLevels` e `StockReservations`, portas `InventoryRepository`, `UnitOfWork`, `Clock`), `infra/` (repositório Prisma, controller de admin, DTO). Exporta `StockLevels` (situação para a vitrine) e `StockReservations` (reserva para o carrinho e o pedido).
- **Saldo físico** em `inventory_levels` (uma linha por variante; sem linha = 0). **Disponível = físico − reservas no prazo**, calculado na leitura.
- **Pedido**: no checkout, `transfer` passa as unidades do dono `cart:<userId>` para `order:<id>`, travando os saldos em ordem de variante; pago, `sell` dá baixa (`SALE`) e encerra a reserva; cancelado depois de pago, `restock` devolve (`RETURN`).
- **Movimentos** (`stock_movements`): entrada (`RECEIPT`, só soma) e ajuste (`ADJUSTMENT`, soma ou subtrai, nunca zero), sempre com motivo e autor (do token). Histórico só de inclusão: um trigger recusa UPDATE e DELETE; corrigir é lançar outro ajuste. A baixa é o UPDATE condicional atômico das regras de domínio; ajuste que deixaria o físico negativo é 422.
- **Reservas** (`stock_reservations`, chave `holder + variant_id`, dono `cart:<userId>`): prender trava a linha do saldo (`FOR UPDATE`), soma as reservas no prazo dos outros donos e só grava se couber. Diminuir o que já tem sempre pode, mesmo se um ajuste deixou o físico abaixo das reservas. Ordem das travas: carrinho, depois saldo, reserva e item; toda escrita do carrinho, inclusive tirar e esvaziar, começa pela linha `carts`.
- **Vencimento**: reserva vencida não conta, mesmo antes de ser apagada. `StockReservations.releaseExpired()` apaga as que acabaram há mais de 30 min (a espera do teto); o job `delete-ended-reservations` roda a cada 10 min.
- **Carga inicial**: a migração não cria saldo para as variantes que já existem; num banco com catálogo, tudo aparece esgotado até o admin lançar as entradas.
- **Contra robôs** (revisão de segurança, 18/12, OWASP API6:2023): teto de 2 h para a reserva contínua, que tirar e pôr o item não zera, com 30 min de espera depois dele, e até 100 `PUT` por cliente a cada 10 min (429 com `Retry-After`). O limite de taxa usa o Redis e falha fechado: com o Redis fora do ar, o `PUT` do carrinho falha (GET e DELETE seguem). Limite que fica: a 422 revela o disponível exato até 10 unidades, e um robô com várias contas ainda disputa a unidade no instante em que a reserva vence; detecção de automação entra antes do deploy.
- **O cliente vê a situação, nunca a quantidade** (decisão do usuário): `IN_STOCK`, `LOW_STOCK` (até 3 disponíveis) ou `OUT_OF_STOCK` em cada variante da vitrine, e `inStock` no produto.
- **Rotas de admin**: `GET /admin/inventory/:variantId` (`inventory:read`; saldo, reservado, disponível e os 20 últimos movimentos) e `POST /admin/inventory/:variantId/movements` (`inventory:read` + `inventory:write`).

## Frete

- **Valor por UF** em `shipping_rates`, editado pelo admin. UF sem linha paga o padrão (`SHIPPING_DEFAULT_CENTS`, R$ 19,90). Subtotal a partir de `SHIPPING_FREE_ABOVE_CENTS` (R$ 299,00) tem frete grátis em qualquer UF (decisão do usuário, 30/12; os valores são exemplos).
- **Rotas de admin**: `GET /admin/shipping/rates` (`shipping:read`), `PUT` e `DELETE /admin/shipping/rates/:state` (`shipping:read` + `shipping:write`).

## Pedidos

- **Módulo hexagonal** (`orders/`): `domain/order.ts` (transições, prazo, teto), `application/` (`Checkout`, `OrderLifecycle`, `OrderQueries` e a porta `OrderRepository`), `infra/`. Exporta `OrderLifecycle` e `OrderQueries`.
- **Checkout**: `GET /me/checkout?addressId=` mostra itens, frete e total. `POST /me/orders` recebe o endereço e o total que o cliente viu (`expectedTotalCents`); se o carrinho ou o total mudou, 409 e nada é criado. Preço, nome, SKU, opções e endereço são copiados para o pedido.
- **Idempotência**: header `Idempotency-Key` obrigatório (16 a 128 caracteres), único por cliente e preso ao corpo por hash. Repetir devolve o mesmo pedido, inclusive com envios simultâneos (a trava do carrinho os põe em fila); a mesma chave com outros dados é 422.
- **Estados**: `PENDING → PAID → SHIPPED → DELIVERED`, e `CANCELED` a partir de `PENDING` ou `PAID` (o cliente e o admin cancelam até o envio). Reembolso pendente não é um estado: é `CANCELED` com `paid_at` e sem `refunded_at` (`refundPending`), e quem o executa é o módulo de pagamentos.
- **Prazo de 30 min** para pagar (decisão do usuário, 30/12), com a reserva de estoque vencendo junto. Pagamento depois do prazo é recusado, porque as unidades já podem ser de outro; o módulo de pagamentos devolve o dinheiro. O job `cancel-expired-orders` cancela os vencidos a cada minuto.
- **Pagamento** não tem rota: `OrderLifecycle.confirmPayment` é chamado pelo módulo de pagamentos. Repetir não tem efeito; com o prazo vencido, o pedido cancelado ou sem estoque, lança `PaymentRefusedError`, e o dinheiro deve ser devolvido.
- **Exceção à regra 3**: `Checkout` e `OrderPayment` (pagamentos) usam o `RateLimiter` de `shared/` direto, sem porta. É um serviço transversal do projeto, sem outra implementação à vista.
- **Limites**: 3 pedidos aguardando pagamento por cliente e 20 tentativas de checkout por hora (429; falha fechado sem Redis).
- **Limite conhecido** (revisão de segurança, 30/12): o prazo do pedido não pago não conta no teto de 2 h da reserva do carrinho, então uma conta pode alternar carrinho e pedido vencido e manter unidades presas, dentro dos limites acima. Opção em aberto: um teto diário de pedidos não pagos por cliente.
- **Travas**: no checkout, carrinho → saldos em ordem de variante → reservas. Nas mudanças de status, pedido → saldos. Toda mudança trava a linha do pedido antes de ler o status.
- **Banco**: CHECK de total = subtotal + frete, de `paid_at` e de `cancel_reason` coerentes com o status; `order_status_changes` só aceita inclusão (trigger).
- **Privacidade**: pedido de outro cliente é 404. A lista do admin não traz endereço; o cliente não vê quem da equipe mexeu no pedido.

## Pagamentos

- **Módulo hexagonal** (`payments/`): `domain/payment.ts` (transições, conferência com o gateway, intervalos), `application/` (`OrderPayment`, `ChargeRegistration`, `PaymentSettlement` e as portas `PaymentRepository` e `PaymentGateway`), `infra/` (Prisma, cliente HTTP do gateway, assinatura do webhook). Só Pix; cartão fica para depois.
- **Uma cobrança por pedido** (`order_id` único), com o total gravado no pedido, nunca um valor de quem chama. `POST /me/orders/:id/payment` devolve sempre a mesma. A linha é gravada antes de chamar o gateway, e a chamada leva uma chave de idempotência: se a resposta se perde, repetir não cobra de novo.
- **O Pix vence 1 min antes do pedido**, para o pagamento do último minuto ser confirmado no prazo. No minuto final não se cria cobrança (422).
- **O webhook avisa, o gateway decide.** `POST /webhooks/payments` confere a assinatura (HMAC-SHA256 de `id.horário.corpo`, tolerância de 5 min) sobre o corpo cru, antes de interpretá-lo, grava o evento e responde 200. O job `settle-payments` (5 s) consulta a cobrança no gateway e age conforme a resposta. Por isso aviso repetido, fora de ordem ou perdido dá no mesmo.
- **Conciliação**: sem aviso, a cobrança em aberto é consultada a cada 2 min, sempre no vencimento do Pix e, dali até o do pedido, a cada 10 s, para confirmar quem pagou no fim do prazo, mesmo que o gateway já a dê por vencida; depois, mais uma vez 1 h depois do vencimento, para achar o pagamento atrasado. Falha espera 30 s e dobra até 1 h (`attempts`, `next_check_at`), ou até 2 min enquanto o Pix está aberto. Com o gateway fora do ar, a rodada para na primeira cobrança; lento, ela para em 30 s, porque os outros jobs usam a mesma fila.
- **Estados**: `PENDING → PAID → REFUND_PENDING → REFUNDED`, mais `EXPIRED` e `UNDER_REVIEW`. Vencida ainda pode virar paga (banco que confirma com atraso), e aí o dinheiro volta.
- **Reembolso automático e total** (decisão do usuário, 31/12): pedido pago e cancelado (`ORDER_CANCELED`), ou dinheiro que chegou quando o pedido não podia mais ser atendido (`PAYMENT_REFUSED`: prazo, cancelamento ou estoque). A recusa só devolve cobrança ainda não confirmada; `ORDER_CANCELED`, só a já paga. Depois de uma falha, consulta a cobrança antes de pedir o reembolso de novo.
- **`UNDER_REVIEW`**: valor, moeda ou referência diferente do que cobramos. Nada é confirmado nem devolvido; aparece no log de erro e em `GET /admin/payments` (`payments:read`). **Limite conhecido**: resolver é manual, ainda sem rota.
- **Transação**: a chamada ao gateway fica fora dela; depois, a cobrança é travada e o estado conferido de novo. Cobrança paga e pedido confirmado são gravados juntos. Ordem das travas: cobrança → pedido → saldos.
- **Segredos**: `PAYMENT_GATEWAY_API_KEY` e `PAYMENT_WEBHOOK_SECRETS` (até 3, separados por vírgula; na troca, o novo e o antigo valem juntos). Em produção, `PAYMENT_GATEWAY_URL` só aceita `https`.
- **Limites**: 20 pedidos de Pix por cliente a cada 10 min (falha fechado sem Redis). O webhook não tem limite de taxa: a assinatura é conferida em memória, com corpo de até 64 KiB, antes de qualquer acesso ao banco.
- **Limite conhecido**: quem pagou no prazo, mas só pôde ser confirmado depois dele (gateway ou API fora do ar), recebe o dinheiro de volta, porque o estoque já foi solto. Pagamento que o gateway só confirme mais de 1 h após o vencimento, e sem aviso, não é visto.
- **Limite conhecido**: cobrança que o gateway diz não conhecer (404) é tentada de novo a cada hora, sem fim; aparece no log de erro e em `failedAttempts` na lista da equipe. Pedido recusado por falta de estoque segue `PENDING`, com a reserva dos outros itens, até o prazo de 30 min ou o cancelamento; o dinheiro volta antes disso.
- **Antes de um provedor real**: rota para resolver `UNDER_REVIEW`; tratar a devolução feita fora da API (painel do provedor, contestação), porque cobrança `PAID` não é mais consultada e o pedido poderia ser enviado; conciliação diária para o pagamento visto mais de 1 h depois; conferir como o provedor responde a um reembolso repetido que ainda não terminou.
- **Pendência**: `payment_events` cresce a cada aviso e nada o limpa.
- **Gateway simulado** (`src/gateway-simulator/`, `npm run gateway`): outro programa, em memória, só em `127.0.0.1`. Não importa a API nem é importado por ela; atrasa, falha, repete e perde avisos sob comando. Hoje vai para o `dist/`; a imagem de produção, ainda por fazer, deve deixá-lo de fora.

## Jobs

- **BullMQ** direto, sem `@nestjs/bullmq`, em `modules/jobs`. O módulo não tem regra: agenda e chama casos de uso exportados.
- **O Postgres é a fonte da verdade.** O Redis guarda só o agendamento, refeito a cada conexão, inclusive se o Redis voltar vazio (`upsertJobScheduler` com id fixo, então várias instâncias não duplicam). Um job pode rodar duas vezes; os casos de uso conferem o estado com a linha travada.
- **Redis fora do ar**: a API sobe e desliga normalmente; o agendamento espera a reconexão. Conexão própria, porque a compartilhada corta comandos em 1 s.
- **`JOBS_ENABLED=false`** deixa um processo só com HTTP.

## Segurança

- **Alvo: OWASP ASVS 5.0 nível 2.** O checklist de revisão está em [docs/review/security.md](docs/review/security.md) e o de infraestrutura em [docs/review/infra.md](docs/review/infra.md); os resumos das fontes oficiais, em `docs/review/sources/`.
- **Servidor HTTP** (`src/shared/http/http-server.ts`, usado pelo `main.ts` e pelo e2e): corpo até 64 KiB (413 acima), só JSON (415 para formulário, texto ou outro tipo; imagem, só nas rotas com `IMAGE_UPLOAD`; o Nest sobe com `bodyParser: false` e o parser de `text/plain` do Fastify é removido), `requestTimeout` de 120 s (conta o envio do corpo: uma foto de 10 MB passa numa conexão de 0,7 Mbps), `trustProxy` só para os endereços de `TRUSTED_PROXIES` (vazio por padrão), e toda resposta com `Cache-Control: no-store`, `nosniff` e os headers anti-frame. CORS desligado enquanto não houver front. HSTS e TLS ficam no proxy do deploy.
- **Fotos de produto** (`catalog/images`): só `catalog:write` envia. O corpo chega ao controller como stream e só é lido depois dos guards, com limite de 10 MB. Numa recusa antes do fim do envio, o resto é descartado se o tamanho declarado cabe no limite (fechar a conexão esconderia o 401 do cliente); acima dele, a conexão fecha. O arquivo é reconhecido pelo conteúdo (JPEG, PNG ou WebP; os outros leitores do `sharp` ficam desligados), limitado a 40 megapixels e refeito em WebP: o original nunca é guardado, e os metadados saem. O nome é nosso. No bucket, o público só lê arquivo por arquivo, e só na pasta `products/`; listar e gravar exigem a chave. Nenhuma chamada ao armazenamento acontece dentro de uma transação do banco.
- **Banco**: `statement_timeout` de 10 s e `idle_in_transaction_session_timeout` de 15 s em cada conexão.
- **Pendências antes do primeiro deploy**: log estruturado com os eventos de segurança (login, 403, tentativas de passar de limite; ASVS 16.3), roles separadas no Postgres (migração × aplicação), ACL, TLS, `maxmemory-policy noeviction` e persistência no Redis (exigências do BullMQ), e a imagem Docker conforme o infra.md.

## Regras de domínio que valem para todo o projeto

- **Dinheiro em centavos inteiros** (`Money`), nunca `float`.
- **Preço congelado no item do pedido.** Alterar o produto não muda pedidos já feitos.
- **Estoque sem venda acima do disponível.** Baixa condicional atômica: `updateMany({ where: { id, stock: { gte: n } }, data: { stock: { decrement: n } } })` e `count === 0` = sem estoque. `$queryRaw ... FOR UPDATE` só quando for preciso ler e travar antes de decidir.
- **Idempotência.** `Idempotency-Key` no checkout; webhooks do gateway deduplicados pelo id do evento.
- **Pedido como máquina de estados**: `PENDING → PAID → SHIPPED → DELIVERED`, mais `CANCELED`, com transições validadas no domínio.
- **Eventos assíncronos via outbox** (quando existirem): o evento é gravado na mesma transação da mudança e publicado depois.

## Testes

| Camada | Onde | Ferramenta |
|---|---|---|
| Domínio e serviços | `src/**/*.spec.ts`, ao lado do código | Jest, sem banco |
| Integração e e2e | `test/**/*.e2e-spec.ts` | Jest + Testcontainers (Postgres e Redis reais) + supertest |

Feature nova entra com teste. Bug em fluxo importante entra com um teste que reproduz a falha.

## Roteiro

1. **Fase 1, núcleo:** este monólito, módulo a módulo (catálogo ✓ → clientes/auth ✓ → carrinho ✓ → estoque ✓ → pedidos ✓ → pagamentos simulados ✓).
2. **Fase 2, primeiro serviço distribuído:** extrair pagamentos ou estoque para um serviço TypeScript separado, com RabbitMQ ou Kafka, outbox e saga.
3. **Fase 3, operar em escala:** Kubernetes local, OpenTelemetry e teste de carga com k6.
