# Fontes de verdade do Rev

O Rev decide com base nestas fontes, nesta ordem. Quando duas fontes discordam, vale a mais alta da lista.

1. **O código instalado.** `package-lock.json` diz qual versão roda. Os tipos e o código em `node_modules/<pacote>` dizem como ela se comporta. Na dúvida sobre uma API, o Rev confere ali (`.d.ts`, `CHANGELOG.md`, o código) ou roda um teste existente.
2. **A documentação oficial da versão instalada.** Os resumos desta pasta foram lidos nas páginas oficiais e têm a data de leitura. Se um resumo não cobrir a dúvida, o Rev consulta a página oficial, no endereço da versão certa (ver "Armadilhas de versão").
3. **As decisões do projeto:** [ARCHITECTURE.md](../../../ARCHITECTURE.md). Ele vence as boas práticas genéricas quando escolhe outro caminho de propósito.
4. **Os guias de revisão:** [../](../README.md). São os checklists derivados das três fontes acima.

## Resumos por stack

| Arquivo | Versão no projeto | Fontes oficiais |
|---|---|---|
| [nestjs-fastify.md](nestjs-fastify.md) | Nest 11.2, Fastify 5.12 | docs.nestjs.com, fastify.dev |
| [prisma.md](prisma.md) | Prisma 7.10 | prisma.io/docs/orm/v7 |
| [postgres.md](postgres.md) | PostgreSQL 17 | postgresql.org/docs/17 |
| [zod-typescript.md](zod-typescript.md) | Zod 4.6, TypeScript 5.9 | zod.dev, typescriptlang.org, typescript-eslint.io |
| [redis-ioredis.md](redis-ioredis.md) | Redis 8, ioredis 5.11 | github.com/redis/ioredis |
| [bullmq.md](bullmq.md) | BullMQ 6.9 | docs.bullmq.io |
| [images-s3.md](images-s3.md) | sharp 0.35, @aws-sdk/client-s3 3.1200, Versity Gateway 1.12 | sharp.pixelplumbing.com, docs.aws.amazon.com, github.com/aws/aws-sdk-js-v3, github.com/versity/versitygw |
| [security-owasp.md](security-owasp.md) | OWASP ASVS 5.0.0, API Top 10 2023, cheat sheets | github.com/OWASP/ASVS, owasp.org, cheatsheetseries.owasp.org |
| [infra.md](infra.md) | Node 24, Fastify 5.12, PostgreSQL 17, Redis 8, Docker | nodejs.org, fastify.dev, postgresql.org/docs/17, redis.io, cheatsheetseries.owasp.org |
| [github-actions-npm.md](github-actions-npm.md) | GitHub Actions (ubuntu-latest), npm 11.19 | docs.github.com, docs.npmjs.com |
| [auth-libs.md](auth-libs.md) | @nestjs/jwt 11.0, jsonwebtoken 9.0, @node-rs/argon2 2.2 | github.com/nestjs/jwt, github.com/auth0/node-jsonwebtoken, github.com/napi-rs/node-rs |
| [claude-agent-sdk.md](claude-agent-sdk.md) | Claude Agent SDK 0.3.358, @langfuse/otel 6.3 (só em `agents/`) | code.claude.com/docs/en/agent-sdk, langfuse.com |
| [testing.md](testing.md) | Jest 30, Testcontainers 12 | jestjs.io, node.testcontainers.org, docs.nestjs.com |

Os resumos estão escritos com palavras nossas. Não são cópia das documentações, e cada um traz o link para a página original.

## Armadilhas de versão

- **Prisma:** as páginas sem `/v7/` no endereço (`prisma.io/docs/orm/...`) já mostram o **Prisma 8 (RC)**, com outra API de transação (`db.transaction`) e outros códigos de erro. Para este projeto, use os endereços `prisma.io/docs/orm/v7/...`. Exceção: o guia de upgrade, que fica em `prisma.io/docs/guides/upgrade-prisma-orm/v7`.
- **Nest:** `docs.nestjs.com` mostra a versão 12. Algumas APIs não existem no 11, como `app.useSecurityHeaders()`. O projeto fica no Nest 11 porque o `nestjs-zod` não suporta o 12.
- **Zod:** comportamentos mudaram dentro do 4.x (por exemplo, `z.any()` passou a exigir a chave a partir do 4.4). Confira a versão instalada.
- **Node e npm:** o `.nvmrc` fixa a versão exata (24.22.3, com npm 11.19.1) para o CI e a máquina local rodarem a mesma. Com só `24`, o CI pegava uma versão mais nova que a local. Fixar não resolve o travamento intermitente do `npm ci` visto em 14/12 (foi nessa mesma versão, sem causa no log); quem limita o estrago é o timeout do passo no CI. O `engines` só avisa: sem `nvm use`, a máquina roda o Node padrão do PATH.
- **@nestjs/jwt:** o 12 é só ESM e não carrega neste projeto, que compila para CommonJS. O projeto fica no 11.0.x.
- **ioredis:** está na série 6 e o projeto usa a 5. O README diz que, para projetos novos, o cliente recomendado é o `node-redis`, e que o ioredis tem manutenção *best-effort*.

## Como atualizar

Quando uma dependência mudar de versão major ou minor, ou uma stack nova entrar no projeto (ex.: gateway de pagamento):

1. Releia as páginas oficiais da versão nova.
2. Atualize o resumo desta pasta, com a nova data de leitura.
3. Ajuste o guia correspondente em `docs/review/`.

A revisão desse diff é feita pelo próprio Rev.
