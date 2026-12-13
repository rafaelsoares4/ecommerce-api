# PostgreSQL 17: o que a doc oficial diz

Lido em 13/12/2026.

## Locks de linha

Fonte: [explicit-locking](https://www.postgresql.org/docs/17/explicit-locking.html).

**Modos de lock**

| Modo | Bloqueia | Quando usar |
|---|---|---|
| `FOR UPDATE` | `UPDATE`, `DELETE` e qualquer `SELECT FOR …` na linha | `DELETE` e `UPDATE` de chave pegam esse lock sozinhos. |
| `FOR NO KEY UPDATE` | o mesmo, menos `FOR KEY SHARE` | Quando não vai mudar a chave. Não trava `INSERT` em tabelas filhas que referenciam a linha pela FK. |
| `FOR SHARE` | escritas na linha | Bloqueia `UPDATE`, `DELETE`, `FOR UPDATE` e `FOR NO KEY UPDATE`. |
| `FOR KEY SHARE` | só `DELETE` e `UPDATE` de chave | |

**Regras**
- Um `SELECT` comum nunca é bloqueado por lock de linha.
- Pegue os locks **sempre na mesma ordem** e já no modo mais forte que vai precisar. Quando há deadlock, o Postgres aborta uma das transações, sem dizer qual, e a aplicação precisa tentar de novo.
- Não deixe transação aberta esperando o usuário ou uma API externa.
- Advisory lock de sessão ignora rollback. Prefira `pg_advisory_xact_lock`, que é liberado sozinho no fim da transação.
- `SKIP LOCKED` e `NOWAIT` são da [página do SELECT](https://www.postgresql.org/docs/17/sql-select.html#SQL-FOR-UPDATE-SHARE). O `SKIP LOCKED` serve para filas de trabalho.

**Neste projeto:** o `lockProduct` usa `FOR UPDATE`. O `FOR NO KEY UPDATE` também serviria, porque a chave do produto não muda, e deixaria passar inserts de variantes de outras operações. Hoje os fluxos que inserem variantes também travam o produto, então não há diferença prática.

## Isolamento

Fonte: [transaction-iso](https://www.postgresql.org/docs/17/transaction-iso.html).

| Nível | Dirty read | Non-repeatable | Phantom | Anomalia de serialização |
|---|---|---|---|---|
| Read Committed (padrão) | não | sim | sim | sim |
| Repeatable Read | não | não | não (no PG) | sim |
| Serializable | não | não | não | não |

**Read Committed**
- Cada comando vê um snapshot do início do próprio comando.
- Quando um `UPDATE` encontra uma linha que outra transação alterou, ele espera essa transação terminar e reavalia o `WHERE`. Por isso `UPDATE … SET stock = stock - n WHERE stock >= n` é seguro.

**Repeatable Read e Serializable**
- Podem falhar com o erro `40001`, e a aplicação tem que repetir a transação inteira.
- Em Serializable, marque `READ ONLY` quando puder e mantenha a transação curta.

**Unicidade**
- Conferir antes de inserir não garante nada, em nenhum nível. Quem garante é a constraint `UNIQUE`, com tratamento do erro.

## Datas

Fonte: [datatype-datetime](https://www.postgresql.org/docs/17/datatype-datetime.html).
- `timestamptz` não guarda o fuso. Ele converte para UTC na entrada e mostra no fuso da sessão. Use-o para instantes (criação, pagamento, expiração).
- Um literal com offset gravado em `timestamp` (sem fuso) perde o offset em silêncio.
- Prefira nomes IANA (`America/Sao_Paulo`) a abreviações.
- Em views e funções, use `CURRENT_TIMESTAMP`, e não a string `'now'`, que é fixada quando o objeto é criado.
