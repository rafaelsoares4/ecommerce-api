# Redis 8 com ioredis 5

Cliente único em `src/shared/cache` (provider com listener de `error`, `quit` quando pronto e `disconnect` quando não). BullMQ entra quando houver jobs.

## Uso

- [ ] Redis é **cache e coordenação**, não fonte da verdade. Dado que não pode se perder (pedido, pagamento, estoque) fica no Postgres. Usar Redis como única cópia disso é **P1**.
- [ ] Toda chave tem prefixo por módulo e propósito (`catalog:product:<id>`, `auth:login-attempts:<email>`) e **TTL**. Chave sem TTL que cresce com o uso é P2.
- [ ] Nada de `KEYS *` (bloqueia o servidor): usar `SCAN` ou estruturar as chaves para não precisar.
- [ ] Contadores e limites com operações atômicas: `INCR` + `EXPIRE` numa `MULTI`/pipeline (ou `SET ... NX EX`). `GET`, somar e `SET` é race condition: P2 (P1 se for limite de segurança como tentativas de login).
- [ ] Lock distribuído só com `SET key token NX PX ttl` e liberação conferindo o token (script Lua). `DEL` sem conferir o dono pode soltar o lock de outro: P1.

## Cache

- [ ] Estratégia explícita: cache-aside com TTL curto, invalidação na escrita (apagar a chave depois do commit da transação, não antes).
- [ ] Nunca cachear resposta que dependa do usuário em chave sem o id do usuário (vaza dado entre clientes: P1).
- [ ] Valor serializado com JSON e validado/tipado na leitura; a forma pode mudar entre deploys (versão no prefixo da chave quando mudar).

## Falhas

Detalhes e fontes: [sources/redis-ioredis.md](sources/redis-ioredis.md).

- [ ] `pipeline().exec()` devolve `[err, result]` por comando: conferir cada um.
- [ ] Fila offline do ioredis vem ligada (comandos esperam reconectar): em rate limit e health, desligar ou pôr timeout.
- [ ] Redis fora do ar não derruba rota que só usa cache: cair para o banco e logar. Rate limit e locks de segurança, ao contrário, **falham fechado** (recusam) e isso é decisão escrita.
- [ ] Comandos com timeout (`commandTimeout`) para não pendurar a requisição.
- [ ] Testes de integração usam o Redis do Testcontainers; existe o `stopRedis()` no harness para testar a queda.
