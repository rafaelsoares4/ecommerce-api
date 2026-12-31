# Prisma 7: o que a doc oficial diz

Lido em 13/12/2026, nas páginas `prisma.io/docs/orm/v7/...`. As páginas sem `/v7/` já mostram o Prisma 8 (RC) e não valem aqui.

## O que mudou no 7 ([guia de upgrade](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7))

- **Requisitos:** Node 20.19 ou mais novo e TypeScript 5.4 ou mais novo.
- **Generator e adapter:** o generator é o `prisma-client`, com `output` obrigatório, e o cliente gerado sai de `node_modules`. O driver adapter (`PrismaPg`) é obrigatório, e as opções `datasources` e `datasourceUrl` do construtor foram removidas.
- **Configuração:** a URL do banco fica no `prisma.config.ts` (`url` no `datasource` do schema está obsoleta). Desde a 7.10, um `prisma7.config.ts` tem prioridade se existir.
- **Variáveis de ambiente:** o Prisma não carrega o `.env` sozinho. Sem `DATABASE_URL` no ambiente, o `pg` falha com "client password must be a string".
- **Comandos:** `migrate dev` e `db push` não rodam mais `generate` nem seed; o seed agora é `prisma db seed`. As flags `--skip-generate` e `--skip-seed` foram removidas.
- **Removidos:** o middleware `$use` (troque por `$extends` com `query`) e o metrics.
- **Enums:** os enums gerados usam os nomes do schema, não os do `@map`.
- **Pool do `pg`, defaults que mudaram:** `max` 10, `connectionTimeoutMillis` **0 (espera sem limite por uma conexão)** e `idleTimeoutMillis` 10 s. A configuração vai nas opções do `PrismaPg`, não na URL. Os parâmetros `connection_limit` e `pool_timeout` da URL não valem mais.

## Transações ([v7/transactions](https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions))

**Formas de transação**
- Na forma em array, as operações rodam em sequência e são atômicas, mas uma não usa o resultado da outra.
- Na forma interativa (`$transaction(async (tx) => …)`), toda chamada precisa usar o `tx`; o cliente global fica fora da transação. Retornar do callback faz commit, e lançar exceção faz rollback.

**Limites e cuidados**
- Os padrões são `maxWait` de **2000 ms** e `timeout` de **5000 ms**.
- Mantenha a transação curta, sem rede, email ou fila dentro dela.
- `Promise.all` dentro da transação roda **em série**, porque é uma conexão só.
- Nested writes são atômicos. `updateMany`, `deleteMany` e `createMany` já rodam como transação, mas não aceitam nested writes.

**Isolamento e concorrência**
- O padrão é ReadCommitted. Com `Serializable`, faça retry só no erro `P2034`; a doc mostra 5 tentativas.
- A doc sugere controle otimista: uma coluna `version` mais `updateMany` com `where { id, version }`, conferindo o `count`.

## SQL cru ([raw-queries](https://www.prisma.io/docs/orm/v7/prisma-client/using-raw-sql/raw-queries))

**Segurança**
- Use `$queryRaw` e `$executeRaw` só com tagged template ou `Prisma.sql`. As variantes `Unsafe` com texto montado a partir de entrada do usuário permitem SQL injection.
- As variáveis do template só servem para **valores**. Nome de tabela ou coluna e `ASC`/`DESC` precisam de lista fixa. `Prisma.raw` com entrada de usuário é inseguro.

**Tipos**
- Uma instrução por chamada.
- Não há cast implícito: inteiros do JS vão como INT8, então use `::int4` ou `::text` quando precisar.
- O genérico `$queryRaw<T>` não valida nada em runtime.

## Erros ([v7/error-reference](https://prisma.io/docs/orm/v7/reference/error-reference))

| Código | Significado |
|---|---|
| `P2002` | único violado |
| `P2003` | FK violada |
| `P2025` | registro exigido não encontrado |
| `P2034` | conflito de escrita ou deadlock (fazer retry) |
| `P2024` | timeout para pegar conexão do pool |
| `P2028` | erro da API de transação |
| `P1008` | operação expirou |

O formato de `meta` com driver adapter não está documentado. Neste projeto, o `uniqueViolation` lê `meta.driverAdapterError.cause.constraint.index`, o que foi conferido na prática.

## Paginação e migrações

**Paginação**
- Paginar por offset (`skip`) fica mais caro quanto maior o offset.
- Para listas grandes, a doc recomenda cursor, com `orderBy` determinístico (desempatar por campo único).

**Migrações**
- `migrate dev` e `reset` são só para desenvolvimento. Em CI e produção, use `migrate deploy`, que não detecta drift nem gera o cliente.
- Para editar o SQL antes de aplicar, use `migrate dev --create-only`.
- Renomear um campo no schema gera DROP e ADD, e os dados se perdem. Edite para `RENAME COLUMN`.
- Mudança sem downtime segue o padrão expand/contract.
- As migrações usam um advisory lock com timeout de 10 s.

**Tipo de data**
- O `DateTime` padrão no Postgres é `timestamp(3)`, **sem fuso**. Use `@db.Timestamptz(3)`.

**Regras escritas à mão na migração** (conferido no 7.10.1, 14/12/2026)
- O `migrate diff`/`migrate dev` não remove um índice único parcial nem um CHECK criados à mão: `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma` dá migração vazia. Mesmo assim, cada regra dessas leva um comentário `///` no schema apontando a migração.

**`include` com relações irmãs dentro de transação** (conferido no 7.10.1, 14/12/2026, no código do runtime: `query-interpreter.ts`, nó `join`)
- O Prisma busca em paralelo (`Promise.all`) as relações irmãs de um `include` (ex.: `category`, `options` e `variants` no mesmo nível). Fora de transação cada busca pega uma conexão do pool. Dentro de `$transaction` todas vão para a mesma conexão, e o `pg` 8.23 avisa `Calling client.query() when the client is already executing a query`, que vira erro no `pg` 9. O aviso só sai com três ou mais consultas simultâneas (medido no 8.23.1, 30/12/2026).
- Dentro de transação, ler só o que a regra precisa, com uma relação por nível, e fazer a leitura completa depois do commit.
