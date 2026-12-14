# ecommerce-api

API de e-commerce em TypeScript: monólito modular com NestJS, Fastify, Prisma, PostgreSQL e Redis. As decisões e convenções estão em [ARCHITECTURE.md](ARCHITECTURE.md).

## Requisitos

- Node.js 24 (`.nvmrc`)
- Docker (Docker Desktop, Colima ou outro runtime compatível)

## Primeiros passos

```bash
npm install            # também gera o cliente do Prisma
cp .env.example .env   # e troque a ADMIN_API_KEY: openssl rand -hex 32
npm run db:up          # Postgres na porta 5433 e Redis na 6380
npx prisma migrate deploy
npm run start:dev
```

```bash
curl http://localhost:3333/health
# {"status":"ok","checks":{"database":"up","redis":"up"}}
```

## Rotas

| Rota | Acesso | O que faz |
|---|---|---|
| `GET /health` | público | Estado do Postgres e do Redis |
| `GET /categories` | público | Árvore de categorias |
| `GET /products?category=&cursor=&limit=` | público | Vitrine: produtos publicados, com o menor preço |
| `GET /products/:slug` | público | Produto com opções e variantes à venda |
| `POST /admin/categories`, `PATCH /admin/categories/:id` | `catalog:write` | Gestão de categorias |
| `GET/POST /admin/products`, `GET/PATCH /admin/products/:id` | `catalog:write` | Gestão de produtos (inclui rascunhos e arquivados) |
| `POST /admin/products/:id/{publish,unpublish,archive,restore}` | `catalog:write` | Mudança de status |
| `POST /admin/products/:id/variants` | `catalog:write` | Nova variante (aceita valor novo de opção existente) |
| `PATCH /admin/variants/:id`, `POST /admin/variants/:id/{archive,restore}` | `catalog:write` | Preço e status da variante |

As rotas `/admin` exigem, por enquanto, o header `x-api-key` com a `ADMIN_API_KEY` do `.env` (ver [ARCHITECTURE.md](ARCHITECTURE.md#autorização-rbac-por-permissões)).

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
| `npm run db:up` / `npm run db:down` | Sobe e derruba o Postgres e o Redis do `docker-compose.yml` |
| `npm run prisma:migrate` | Cria e aplica uma migração a partir do `prisma/schema.prisma` |

### Testcontainers com Colima

O Testcontainers procura o Docker em `/var/run/docker.sock`. Com Colima, exporte antes de rodar os e2e:

```bash
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
```
