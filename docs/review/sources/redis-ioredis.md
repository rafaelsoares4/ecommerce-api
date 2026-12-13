# Redis e ioredis: o que a doc oficial diz

Lido em 13/12/2026, no [README do ioredis](https://github.com/redis/ioredis). A página de locks distribuídos do redis.io respondeu 404, então a regra de lock nos guias vem do padrão `SET NX PX` com liberação conferida por token, que é de conhecimento geral e ainda não foi relida numa fonte oficial.

**Situação do cliente**
- O README diz que o ioredis tem manutenção *best-effort* e recomenda o `node-redis` para projetos novos. A série atual é a 6, que exige Node 20 ou mais novo, e o projeto usa a 5. Isso é uma decisão a registrar, não um bug.

**Erros e reconexão**
- O evento `error` só é emitido quando há um listener. Sem listener, o processo pode cair. O projeto registra um listener em `shared/cache`.
- `retryStrategy` devolve o atraso em ms. Se devolver algo que não é número, o cliente para de reconectar.
- `maxRetriesPerRequest` vem como 20 tentativas de reconexão por comando. Com `null`, o comando espera para sempre.
- `enableOfflineQueue` vem **ligado**: os comandos enviados com o Redis fora do ar ficam na fila até reconectar. Para falhar rápido (rate limit, health), desligue a fila ou use um timeout na aplicação.
- Com `reconnectOnError` devolvendo 2, o comando é reenviado depois de reconectar. Não use isso em escrita não idempotente.
- Erros do servidor chegam como `ReplyError`.

**Pipeline e MULTI**
- `pipeline().exec()` devolve `[err, result]` **por comando**. O erro geral vem `null`, então confira cada item.
- `multi()` com comando inválido falha inteiro com `EXECABORT`.
- `multi({ pipeline: false })` envia cada comando na hora e **não é atômico**.

**Chaves e conexões**
- O `keyPrefix` não se aplica a `KEYS` e `SCAN`, que recebem padrão, nem aos nomes de chave devolvidos.
- Uma conexão que fez `subscribe` só aceita comandos de pub/sub. Use uma conexão separada para isso.

**Neste projeto:** o cliente é criado sem `commandTimeout` e com a fila offline ligada. Hoje só o health usa o Redis, e ele já tem um timeout de 2 s. Quando o Redis entrar no rate limit do login, defina o comportamento com o Redis fora do ar (falhar fechado) e o timeout dos comandos.
