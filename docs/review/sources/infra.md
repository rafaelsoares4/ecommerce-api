# Infraestrutura: o que as fontes oficiais dizem

Lido em 18/12/2026. Versões do projeto: Node 24.22, Fastify 5.12.9, PostgreSQL 17, Redis 8. Ainda não há Dockerfile nem deploy: o `docker-compose.yml` é só do ambiente local. Este resumo é a base do guia [../infra.md](../infra.md) para quando o deploy existir.

## Node.js

Fonte: [Security Best Practices](https://nodejs.org/en/learn/getting-started/security-best-practices).

- **DoS e Slowloris**: proxy reverso na frente; timeouts do servidor HTTP configurados; limite de requisições por socket; erro de socket tratado.
- **Request smuggling**: nunca `insecureHTTPParser`; o proxy normaliza requisições ambíguas.
- **Inspector** (`--inspect`) nunca em produção.
- **Segredos**: comparar com `crypto.timingSafeEqual`.
- **Supply chain**: lockfile, `npm ci`, `npm audit` no CI, `--ignore-scripts` quando possível. A página cita `--min-release-age` (npm 11.10+; o projeto usa 11.19).
- **Prototype pollution**: validar por schema antes de qualquer merge; evitar merge recursivo de objeto da entrada.
- **Permission model** (`--permission`, `--allow-fs-read`, …): restringe arquivo, rede e processos; links simbólicos relativos escapam dos caminhos permitidos.

Fonte: [OWASP Node.js Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html) (parte final resumida pela ferramenta de leitura).

- Limite de corpo por rota e também no proxy; nada síncrono pesado no event loop.
- Query string que vira array ou objeto (`?a[b]=c`) é entrada como outra qualquer.
- Log estruturado, sem senha, token ou `Authorization`, com CR/LF removidos.
- Rate limit com store compartilhado entre instâncias; atrás de proxy, confiar só nos proxies conhecidos, nunca `true`.
- `uncaughtException` só para registrar e sair com código ≠ 0.

## Fastify 5

Fontes: [Server](https://fastify.dev/docs/latest/Reference/Server/), [ContentTypeParser](https://fastify.dev/docs/latest/Reference/ContentTypeParser/) e [Recommendations](https://fastify.dev/docs/latest/Guides/Recommendations/). O fim da página Server veio resumido; os padrões abaixo foram conferidos em `node_modules/fastify` (5.12.9) quando marcados com ✓.

| Opção | Padrão | Nota |
|---|---|---|
| `bodyLimit` | 1 MiB ✓ | Acima disso, `FST_ERR_CTP_BODY_TOO_LARGE` (413). |
| `requestTimeout` | 0 | A doc pede valor não zero sem proxy na frente. Conta o corpo inteiro; o projeto usa 120 s, por causa das fotos. |
| `connectionTimeout` | 0 |  |
| `keepAliveTimeout` | 72 s | Só HTTP/1. |
| `handlerTimeout` | 0 | Existe na 5.12 ✓ (503 e `request.signal` abortado, cancelamento cooperativo). |
| `trustProxy` | `false` | `true` confia em qualquer um (inseguro); usar IP/CIDR do proxy ou `loopback`. Número é aceito, mas falha fechado: não confia em nenhum salto (`lib/request.js`, 5.12.9). Sem proxy validado, `request.ip`, `ips`, `host` e `protocol` vêm de header forjável. |
| `onProtoPoisoning` / `onConstructorPoisoning` | `'error'` | O parser JSON recusa `__proto__` e `constructor.prototype`. |
| `return503OnClosing` | `true` |  |
| `requestIdHeader` | `false` | Ligar deixa o cliente escolher o id de log, sem validação. |

- **Parsers padrão**: `application/json` e `text/plain`. Outro tipo com corpo: `FST_ERR_CTP_INVALID_MEDIA_TYPE` (415). `GET` e `HEAD` nunca têm o corpo lido.
- **No Nest 11.2**, o `FastifyAdapter` troca o parser JSON e acrescenta `application/x-www-form-urlencoded` (`@nestjs/platform-fastify/adapters/fastify-adapter.js`), a não ser que a aplicação seja criada com `bodyParser: false`.
- **Proxy**: o time do Fastify considera expor o Node direto à internet um antipadrão; TLS, redirect e HSTS ficam no proxy, e o `trustProxy` aponta para ele.

## Headers e CORS (Nest 11)

Fontes: [docs.nestjs.com/security/helmet](https://docs.nestjs.com/security/helmet), [/cors](https://docs.nestjs.com/security/cors), [@fastify/helmet](https://github.com/fastify/fastify-helmet), [@fastify/cors](https://github.com/fastify/fastify-cors). As páginas do Nest já são da v12: `app.useSecurityHeaders()` é da 12.1 e não existe no 11.

- No Nest 11 com Fastify, headers via `@fastify/helmet` (13.x, CommonJS, para Fastify 5). Para uma API só JSON, a CSP quase não tem efeito; os headers que importam são poucos (ver [security-owasp.md](security-owasp.md#rest)).
- **CORS**: sem `origin`, o `@fastify/cors` responde `*`. Allowlist explícita; nunca `origin: true` com `credentials: true`; RegExp com `^`, `$` e esquema. Sem front de outra origem, CORS fica desligado.

## Containers

Fontes: [Docker Security](https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html) (regras 10 a 13 resumidas pela ferramenta) e [NodeJS Docker](https://cheatsheetseries.owasp.org/cheatsheets/NodeJS_Docker_Cheat_Sheet.html).

- Imagem base com tag fixa e digest; build multi-stage; `npm ci --omit=dev` no estágio final; `NODE_ENV=production`.
- `USER node` e `COPY --chown=node:node`; `CMD` em forma exec (`["node", "dist/main.js"]`), com init leve para o SIGTERM chegar ao Node; encerramento gracioso.
- `.dockerignore` com `node_modules`, `.git`, `.env`, `.npmrc`.
- Segredo nunca em `ARG`/`ENV`; no build, `RUN --mount=type=secret`.
- Execução: `--cap-drop all`, `--security-opt=no-new-privileges`, `--read-only` com `tmpfs`, limites de memória, CPU e processos; nunca `--privileged` nem o socket do Docker montado.
- Portas de banco e Redis só em `127.0.0.1` ou rede interna (o Docker passa por cima do UFW).
- Scan da imagem no CI (Trivy, Grype) e rebuild periódico.

## PostgreSQL 17

Fontes: [ssl-tcp](https://www.postgresql.org/docs/17/ssl-tcp.html), [pg_hba.conf](https://www.postgresql.org/docs/17/auth-pg-hba-conf.html), [privilégios](https://www.postgresql.org/docs/17/ddl-priv.html), [schemas](https://www.postgresql.org/docs/17/ddl-schemas.html), [opções de cliente](https://www.postgresql.org/docs/17/runtime-config-client.html).

- **TLS**: `ssl = on`, certificado de CA em produção, chave com permissão 0600. No `pg_hba.conf`, linhas `hostssl` com `scram-sha-256`; `md5` é legado, `password` manda texto claro, `trust` nunca na rede. A primeira linha que casa decide.
- **Privilégios**: o dono da tabela pode tudo, inclusive `DROP`. Por isso (inferência nossa, não dita na página) a aplicação roda com uma role sem posse das tabelas, só com `SELECT/INSERT/UPDATE/DELETE` e `USAGE` nas sequências; as migrações rodam com a role dona.
- **Schema public**: `REVOKE CREATE ON SCHEMA public FROM PUBLIC` em bancos que vieram de versão antiga; quem tem `CREATE` num schema do `search_path` pode sobrepor objetos.
- **Timeouts** (todos 0 por padrão): `statement_timeout`, `lock_timeout`, `idle_in_transaction_session_timeout`, `transaction_timeout`. A doc desaconselha pôr no `postgresql.conf` (vale para todas as sessões): definir por role ou por conexão.

## Redis 8

Fontes: [Security](https://redis.io/docs/latest/operate/oss_and_stack/management/security/) e [ACL](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/).

- Feito para cliente confiável em rede confiável: nunca exposto à internet; `bind` em interface interna; protected mode ligado.
- O usuário `default` vem sem senha e com `+@all`: em produção, desligar ou dar senha, e criar um usuário da aplicação por ACL: `~prefixo:*`, `+@all -@dangerous` ou só as categorias usadas, e `-flushall -flushdb -swapdb` explícitos (padrão de chave não os limita). Nada de `CONFIG` para a aplicação (muda o diretório e o arquivo do dump).
- `rename-command` está obsoleto; o caminho é ACL.
- `AUTH` vai em claro sem TLS; TLS é opcional e precisa ser ligado (diretivas não conferidas nesta leitura).
- Não rodar como root.
