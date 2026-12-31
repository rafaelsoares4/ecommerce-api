# ecommerce-api

API de e-commerce em TypeScript: monólito modular com NestJS, Fastify, Prisma, PostgreSQL e Redis. As decisões e convenções estão em [ARCHITECTURE.md](ARCHITECTURE.md); a documentação técnica detalhada (stack, módulos, dados, testes e registro de decisões), em [docs/technical/](docs/technical/README.md). Os agentes que apoiam o projeto têm documentação e material de estudo separados, em [docs/agents/](docs/agents/README.md).

## Requisitos

- Node.js 24.22.3 (`.nvmrc`; com o nvm, `nvm use`), a mesma versão do CI
- Docker (Docker Desktop, Colima ou outro runtime compatível)

## Primeiros passos

```bash
npm install            # também gera o cliente do Prisma
cp .env.example .env   # troque o JWT_SECRET (openssl rand -hex 32) e confira as variáveis das fotos, abaixo
npm run db:up          # Postgres na porta 5433, Redis na 6380 e armazenamento de fotos na 7070
npx prisma migrate deploy
npm run storage:setup  # cria o bucket das fotos (uma vez)
read -s ADMIN_PASSWORD && export ADMIN_PASSWORD   # a senha não fica no histórico do shell
ADMIN_EMAIL=voce@exemplo.com npm run admin:create
npm run db:seed        # opcional: 12 produtos de exemplo, com estoque
npm run start:dev
```

```bash
curl http://localhost:3333/health
# {"status":"ok","checks":{"database":"up","redis":"up"}}
```

### Pagamentos

A API não sobe sem estas variáveis no `.env`:

```bash
PAYMENT_GATEWAY_URL=http://127.0.0.1:3334
PAYMENT_GATEWAY_API_KEY=   # openssl rand -hex 32
PAYMENT_WEBHOOK_SECRETS=   # openssl rand -hex 32; na troca, novo,antigo
```

O gateway é simulado e roda à parte, com o mesmo `.env`: `npm run gateway`. O código devolvido por `POST /me/orders/:id/payment` se paga nele:

```bash
curl localhost:3334/simulator/pay -H 'content-type: application/json' -d '{"pixCode":"PIX-SIMULADO-..."}'
```

`PUT /simulator/faults` simula problemas: `failNext`, `loseNextResponses`, `delayMs` e `webhookCopies` (0 perde os avisos). As cobranças ficam em memória e somem quando ele para.

### Fotos de produto

As fotos ficam num armazenamento compatível com S3; em desenvolvimento, o [Versity Gateway](https://github.com/versity/versitygw) do `docker-compose.yml`. A API não sobe sem estas variáveis no `.env`:

```bash
STORAGE_ENDPOINT=http://localhost:7070
STORAGE_ACCESS_KEY_ID=ecommerce
STORAGE_SECRET_ACCESS_KEY=ecommerce-local-only
IMAGES_PUBLIC_URL=http://localhost:7070/product-images
```

`STORAGE_REGION` (`us-east-1`) e `STORAGE_BUCKET` (`product-images`) são opcionais. `IMAGES_PUBLIC_URL` é de onde o navegador lê as fotos: em produção, a CDN. O envio leva o arquivo no corpo, sem formulário. Confira o tamanho antes de enviar: acima de 10 MB a API fecha a conexão, e o cliente pode ver um erro de rede em vez do 413. Envie também o `Content-Length`: num stream repassado sem ele, uma recusa (como o 401 do login vencido) também pode parecer erro de rede.

```bash
curl -X POST "localhost:3333/admin/products/$PRODUCT_ID/images?alt=Teclado%20azul&option=Cor&value=Azul" \
  -H "authorization: Bearer $TOKEN" -H 'content-type: image/jpeg' --data-binary @foto.jpg
```

### Atrás de um proxy ou do front

`TRUSTED_PROXIES` (opcional) lista os IPv4 ou faixas que podem informar o IP do cliente no `X-Forwarded-For`. Vazio, vale o IP da conexão. Liste cada salto entre o cliente e a API (o proxy e o servidor do front); se faltar um, todos os clientes dividem os limites de login e cadastro. Cada salto precisa acrescentar no fim do header o IP de quem conectou, nunca só repassar o que recebeu, ou o cliente escolhe o próprio IP:

```bash
TRUSTED_PROXIES=10.0.0.5,10.0.1.0/24
```

## Rotas

| Rota | Acesso | O que faz |
|---|---|---|
| `GET /health` | público | Estado do Postgres e do Redis |
| `POST /auth/register` | público | Cadastro de cliente; devolve os tokens (201) |
| `POST /auth/login` | público | Email e senha → access token (15 min) e refresh token |
| `POST /auth/refresh` | público | Troca o refresh token por um par novo |
| `POST /auth/logout` | público | Encerra a sessão do refresh token (204) |
| `GET/PATCH /me` | login | Conta e perfil (nome, telefone, CPF) |
| `GET/POST /me/addresses`, `PATCH/DELETE /me/addresses/:id` | login | Endereços do cliente (até 10, um padrão) |
| `GET/DELETE /me/cart`, `PUT/DELETE /me/cart/items/:variantId` | login | Carrinho do cliente (até 50 itens, 1–10 unidades cada; preço e total do servidor; reserva o estoque por 30 min, até 2 h seguidas; até 100 alterações a cada 10 min) |
| `GET /me/checkout?addressId=` | login | Prévia do pedido: itens, frete e total |
| `POST /me/orders` | login | Fecha o pedido com o total visto na prévia; exige `Idempotency-Key`; 30 min para pagar |
| `GET /me/orders?cursor=&limit=`, `GET /me/orders/:id` | login | Pedidos do cliente |
| `POST /me/orders/:id/cancel` | login | Cancela até o envio |
| `POST /me/orders/:id/payment` | login | Pix do pedido (cria na primeira vez, depois devolve o mesmo) |
| `GET /me/orders/:id/payment` | login | Situação do pagamento e do reembolso |
| `GET /admin/customers?cursor=&limit=`, `GET /admin/customers/:id` | `customers:read` | Clientes (a lista sem CPF e telefone) |
| `PATCH /admin/customers/:id/status` | `customers:read` + `customers:write` | Ativa ou desativa (desativar encerra as sessões) |
| `GET /categories` | público | Árvore de categorias |
| `GET /products?category=&cursor=&limit=` | público | Vitrine: produtos publicados, com a capa, o menor preço e se há estoque |
| `GET /products/:slug` | público | Produto com fotos, opções e variantes à venda, cada uma com a situação do estoque |
| `POST /admin/categories`, `PATCH /admin/categories/:id` | `catalog:write` | Gestão de categorias |
| `GET/POST /admin/products`, `GET/PATCH /admin/products/:id` | `catalog:write` | Gestão de produtos (inclui rascunhos e arquivados) |
| `POST /admin/products/:id/{publish,unpublish,archive,restore}` | `catalog:write` | Mudança de status |
| `POST /admin/products/:id/variants` | `catalog:write` | Nova variante (aceita valor novo de opção existente) |
| `PATCH /admin/variants/:id`, `POST /admin/variants/:id/{archive,restore}` | `catalog:write` | Preço e status da variante |
| `POST /admin/products/:id/images?alt=&option=&value=` | `catalog:write` | Envia uma foto (JPEG, PNG ou WebP no corpo, até 10 MB; 10 por produto) |
| `PUT /admin/products/:id/images/order` | `catalog:write` | Ordem das fotos; a primeira é a capa |
| `PATCH/DELETE /admin/images/:id` | `catalog:write` | Texto alternativo e opção da foto; exclusão |
| `GET /admin/inventory/:variantId` | `inventory:read` | Saldo, reservado, disponível e últimos movimentos da variante |
| `POST /admin/inventory/:variantId/movements` | `inventory:read` + `inventory:write` | Entrada ou ajuste de estoque, com motivo |
| `GET /admin/shipping/rates` | `shipping:read` | Frete por UF, valor padrão e mínimo para frete grátis |
| `PUT/DELETE /admin/shipping/rates/:state` | `shipping:read` + `shipping:write` | Define ou tira o valor de uma UF |
| `GET /admin/orders?status=&cursor=&limit=`, `GET /admin/orders/:id` | `orders:read` | Pedidos (a lista sem endereço) |
| `POST /admin/orders/:id/{ship,deliver,cancel}` | `orders:read` + `orders:write` | Envio, entrega e cancelamento |
| `GET /admin/payments?status=&cursor=&limit=` | `payments:read` | Cobranças, com as que estão em análise ou com reembolso parado |
| `POST /webhooks/payments` | assinatura | Avisos do gateway de pagamento |

As rotas com login ou permissão exigem `Authorization: Bearer <accessToken>`. O papel admin tem todas as permissões; o cliente, só as rotas de login (ver [ARCHITECTURE.md](ARCHITECTURE.md#autorização-rbac-por-permissões)).

```bash
TOKEN=$(curl -s localhost:3333/auth/login -H 'content-type: application/json' \
  -d '{"email":"voce@exemplo.com","password":"uma-senha-longa"}' | jq -r .accessToken)
curl localhost:3333/admin/customers -H "authorization: Bearer $TOKEN"
```

## CI

Cada PR e cada push na `main` rodam o `.github/workflows/ci.yml`: typecheck, lint, formatação e unitários num job, e o e2e (Testcontainers com Postgres e Redis reais) em outro.

## Dependências

- `overrides.effect` no `package.json`: o `@prisma/config` 7.10 fixa o `effect` numa versão com vulnerabilidade alta conhecida; o override força a correção (`^3.22.6`). Remover quando o Prisma atualizar a dependência.

## Scripts

| Script | O que faz |
|---|---|
| `npm run start:dev` | Sobe a API com recarga automática |
| `npm run build` / `npm run start:prod` | Compila para `dist/` e roda a versão compilada |
| `npm run lint` / `npm run format` | ESLint e Prettier |
| `npm run typecheck` | Checagem de tipos sem gerar arquivos |
| `npm test` | Testes unitários |
| `npm run test:e2e` | Testes e2e com Postgres e Redis reais (Testcontainers, precisa do Docker) |
| `npm run db:up` / `npm run db:down` | Sobe e derruba o Postgres, o Redis e o armazenamento do `docker-compose.yml` |
| `npm run storage:setup` | Cria o bucket das fotos, com leitura pública de cada arquivo |
| `npm run prisma:migrate` | Cria e aplica uma migração a partir do `prisma/schema.prisma` |
| `npm run iris -- "pergunta"` | Pergunta à Iris, a conselheira de produto (antes, `npm --prefix agents ci`; ver [agentes](docs/agents/README.md)) |
| `npm run gateway` | Sobe o gateway de pagamento simulado (só na máquina local) |
| `npm run admin:create` | Cria um admin com `ADMIN_EMAIL` e `ADMIN_PASSWORD` do ambiente |
| `npm run db:seed` | Cria categorias, produtos e estoque de exemplo. Precisa de um admin e só aceita banco local. Pode rodar de novo: nada é duplicado, mas um produto de exemplo despublicado volta a ser publicado |

### Testcontainers com Colima

O Testcontainers procura o Docker em `/var/run/docker.sock`. Com Colima, exporte antes de rodar os e2e:

```bash
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
```
