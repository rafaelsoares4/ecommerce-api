# Guias de revisão de código

Base de conhecimento do **Rev**, o agente revisor (`.claude/agents/rev.md`). Também serve para quem revisa à mão. Toda mudança passa pela revisão **antes do commit**.

| Guia | Quando ler |
|---|---|
| [architecture.md](architecture.md) | Sempre. Fronteiras de módulo, os dois padrões, regras de domínio. |
| [typescript.md](typescript.md) | Sempre. |
| [clean-code.md](clean-code.md) | Sempre. |
| [performance.md](performance.md) | Laços, listas, código no caminho da requisição, jobs, cache em memória. |
| [nestjs-fastify.md](nestjs-fastify.md) | Controllers, módulos, providers, guards, pipes, filtros, `main.ts`. |
| [prisma-postgres.md](prisma-postgres.md) | `schema.prisma`, migrações, repositórios, transações, SQL cru. |
| [zod-validation.md](zod-validation.md) | DTOs, `env.ts`, qualquer entrada externa. |
| [redis.md](redis.md) | Cache, rate limit, locks, filas. |
| [security.md](security.md) | Rotas, auth, tokens, segredos, entrada de usuário, regras de negócio, dados pessoais. Alvo: ASVS 5.0 nível 2. |
| [infra.md](infra.md) | Opções do servidor HTTP, conexão com banco e Redis, `docker-compose.yml`, Dockerfile e deploy. |
| [ci.md](ci.md) | Workflows, `package.json` (scripts, engines, overrides), `.nvmrc`, ruleset da main. |
| [agents.md](agents.md) | `agents/`, `.claude/agents/`, `.claude/skills/`, `docs/product/`, `docs/agents/`. |
| [testing.md](testing.md) | Sempre: toda feature tem teste, todo bug importante tem regressão. |

## Fontes de verdade

Os guias derivam das documentações oficiais da versão instalada, resumidas em [sources/](sources/README.md) com link e data de leitura. Ordem de autoridade: código instalado (`node_modules`) → doc oficial da versão → `ARCHITECTURE.md` → estes guias.

## Prioridades

| Nível | Significado | Commit? |
|---|---|---|
| **P1** | Bug, falha de segurança, perda ou corrupção de dado, quebra de regra de arquitetura, feature sem teste. | Bloqueia. |
| **P2** | Risco real mas limitado: caso de borda sem tratamento, teste fraco, performance que vai doer, contrato HTTP inconsistente. | Corrigir antes do commit, ou justificar por escrito. |
| **P3** | Legibilidade, nome, duplicação pequena, comentário faltando. | Opcional. |

Um ponto só vira P1 ou P2 com o caminho concreto: a entrada, o que acontece e o que deveria acontecer. Preferência de estilo que o lint e o Prettier não cobram é P3, no máximo.

## Fora do escopo da revisão

- O que o `eslint`, o `prettier` e o `tsc` já pegam: o agente roda essas ferramentas e reporta a saída, sem repetir os pontos à mão.
- Código que a mudança não tocou, a menos que a mudança dependa dele e ele esteja errado.

## Um ponto, um lugar

Cada problema aparece uma vez, no guia que é dono do assunto: SQL cru e consulta em laço são do guia do Prisma, não de segurança nem de performance. Se dois guias pegam o mesmo trecho, vale a consequência mais grave.
