# ecommerce-api

API de e-commerce em TypeScript: monólito modular com NestJS, Fastify, Prisma, PostgreSQL e Redis. As decisões e convenções estão em [ARCHITECTURE.md](ARCHITECTURE.md).

## Requisitos

- Node.js 24 (`.nvmrc`)
- Docker (Docker Desktop, Colima ou outro runtime compatível)

## Primeiros passos

```bash
npm install            # também gera o cliente do Prisma
cp .env.example .env
npm run db:up          # Postgres na porta 5433 e Redis na 6380
npm run start:dev
```

```bash
curl http://localhost:3333/health
# {"status":"ok","checks":{"database":"up","redis":"up"}}
```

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
