# Prisma 7 e PostgreSQL 17

Setup: generator `prisma-client` com saída em `src/generated/prisma` (fora do git), driver adapter `@prisma/adapter-pg`, `prisma.config.ts`. Migrações em `prisma/migrations/`, aplicadas com `prisma migrate deploy` (e2e e produção).

## Schema

- [ ] Ids `String @id @default(uuid(7)) @db.Uuid`. UUID v7 é ordenável no tempo: o cursor das listas usa o id.
- [ ] Nomes em snake_case no banco (`@@map`, `@map`), camelCase no TypeScript.
- [ ] Dinheiro: `Int` em centavos com sufixo `Cents`/`_cents`, e `CHECK (... >= 0)` na migração. `Float`/`Decimal` para preço é **P1**.
- [ ] Datas: `DateTime @db.Timestamptz(3)` com `@default(now())` e `@updatedAt`.
- [ ] Unicidade garantida por `@unique`/`@@unique` no banco, **não** por "consultar antes de inserir" (race condition: P1). O conflito vira 409 via `uniqueViolation(error)`, que devolve o nome do índice.
- [ ] Toda FK usada em filtro ou join tem índice (`@@index`). O Postgres não cria índice em FK sozinho. FK sem índice em tabela que cresce é P2.
- [ ] `onDelete` explícito e coerente: `Restrict` para o que pedidos referenciam; `Cascade` só para filhos sem vida própria.
- [ ] Enum do Prisma para estados finitos.
- [ ] Email único sem diferença de maiúsculas: gravar normalizado (minúsculas) e o `@unique` em cima disso.

## Migrações

- [ ] Toda mudança no `schema.prisma` vem com a migração gerada (`prisma migrate dev --name ...`). Schema sem migração é **P1**.
- [ ] Migração já commitada **nunca é editada**; correção vai em migração nova.
- [ ] Regra que o Prisma não expressa (CHECK, índice parcial, `citext`, trigger) vai em SQL na migração, com comentário no schema apontando para ela.
- [ ] Converter `timestamp` em `timestamptz` numa coluna com dados: a migração gerada não tem `USING`, e o Postgres leria os valores no fuso da sessão. Editar para `USING col AT TIME ZONE 'UTC'` (ver `20261213225710_timestamptz`).
- [ ] Migração destrutiva (drop de coluna, mudança de tipo, `NOT NULL` em tabela com dados) tem plano: default, backfill ou duas etapas. P2 sem isso.
- [ ] Índice novo em tabela que já é grande e está em uso: `CREATE INDEX` comum bloqueia as gravações até terminar. Usar `CONCURRENTLY`, sozinho numa migração, porque não roda dentro de transação. Hoje não há tabela assim; antes do primeiro uso, testar com o `prisma migrate deploy` e registrar a fonte em `sources/`.
- [ ] Nada de `prisma migrate reset` ou `db push` como fluxo; `db push` não gera histórico.

## Consultas

- [ ] `select`/`include` explícitos e mínimos; nada de trazer relações inteiras para usar um campo.
- [ ] **N+1**: consulta dentro de loop (`for ... await prisma.x.findUnique`) é P2; usar `include`, `in: ids` ou uma consulta agregada.
- [ ] Lista sempre com `take` limitado e paginação por cursor (`cursor` + `skip: 1` ou `where: { id: { lt: cursor } }` + `orderBy: { id: 'desc' }`). Sem limite é P2.
- [ ] `findUnique`/`findFirst` que pode voltar `null` é tratado (`NotFoundError`), não `!`.
- [ ] `findUniqueOrThrow` só quando o "não existe" é bug interno; para entrada do usuário, preferir `null` → `NotFoundError` (o erro do Prisma viraria 500).
- [ ] Filtro de dono (`where: { id, customerId }`) na própria consulta para autorização por recurso. Buscar por id e conferir o dono depois é aceitável, mas sem esquecer nenhum caminho.

## Índice que serve à consulta

- [ ] Índice composto começa pelas colunas filtradas por igualdade; a de intervalo ou ordenação vem depois.
- [ ] O filtro não anula o índice: função na coluna (`lower(email)`), `LIKE '%x'` ou conversão de tipo precisam de índice próprio ou de dado já normalizado.
- [ ] Índice que nenhuma consulta usa só encarece a gravação: P3.

## SQL cru

- [ ] Só `$queryRaw`/`$executeRaw` com **tagged template** (parametrizado). `$queryRawUnsafe`/`$executeRawUnsafe` com valor de usuário é **P1** (SQL injection).
- [ ] `Prisma.sql`/`Prisma.join` para compor; nunca concatenação de string.
- [ ] Tipos do UUID: `${id}::uuid` quando o Postgres não inferir.

## Transações e concorrência

Detalhes e fontes: [sources/prisma.md](sources/prisma.md), [sources/postgres.md](sources/postgres.md).

- [ ] Transação interativa tem `timeout` padrão de **5 s** e `maxWait` de **2 s**; operação longa precisa de valor explícito (ou não deveria estar numa transação).
- [ ] `Promise.all` dentro da transação roda em série (uma conexão só): não é otimização, e o `pg` 8.23 avisa que consultas simultâneas no mesmo cliente deixam de funcionar no `pg` 9. O mesmo vale para um `include` com duas ou mais relações irmãs, que o Prisma busca em paralelo: dentro da transação, ler só o necessário, uma relação por nível ([sources/prisma.md](sources/prisma.md)). O `test:e2e` roda com `--throw-deprecation`: um aviso desses vira erro e derruba o teste, mas só a partir de três consultas simultâneas (medido no `pg` 8.23.1): duas relações irmãs passam sem aviso e precisam ser vistas na revisão. Possível lacuna, não confirmada: escrita aninhada abre transação interna e pode cair no mesmo caso.

- [ ] Gravação em mais de uma tabela que precisa ser tudo-ou-nada usa `$transaction(async (tx) => ...)`, e **todas** as chamadas dentro usam `tx`, não o cliente global (erro clássico: P1).
- [ ] Dentro da transação: nada de chamada HTTP, fila ou espera longa (segura conexão e locks).
- [ ] Ler-decidir-gravar com concorrência: ou `SELECT ... FOR UPDATE` na linha (como `lockProduct`), ou update condicional atômico (`updateMany` com condição + conferir `count`), ou constraint no banco. Sem nenhum dos três é **P1**.
- [ ] Locks sempre na mesma ordem entre fluxos (evita deadlock), **inclusive remoções e limpezas**: um DELETE que trava o filho antes do pai fecha ciclo com o fluxo que trava pai e depois filho.
- [ ] Nível de isolamento: o padrão é READ COMMITTED. Só subir para SERIALIZABLE com tratamento de retry (erro `P2034`).

## Conexão (Prisma 7 + adapter-pg)

- [ ] Pool configurado no `PrismaPg` (não na URL). No Prisma 7 o `connectionTimeoutMillis` padrão é **0** (espera sem limite por conexão): definir um valor é P2 em código novo que mexa na conexão.
- [ ] Documentação do Prisma consultada em `prisma.io/docs/orm/v7/...`; as páginas sem `/v7/` já são do Prisma 8.

## Erros do Prisma

- `P2002` (único): via `uniqueViolation`, mapeado a uma mensagem por nome de índice. Repassar a mensagem crua do Prisma ao cliente é P2 (vaza nome de tabela).
- `P2025` (registro não encontrado em update/delete): vira `NotFoundError`.
- `P2003` (FK): vira 409 ou 422, conforme o caso.
