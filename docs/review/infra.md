# Infraestrutura

Alvo: **OWASP ASVS 5.0 nível 2** nos capítulos V12 (comunicação) e V13 (configuração). Fontes e detalhes: [sources/infra.md](sources/infra.md).

O projeto ainda não tem deploy. O que já vale hoje está marcado como **agora**; o resto é a lista que o primeiro Dockerfile, o primeiro ambiente e o PR de deploy precisam cumprir.

## Servidor HTTP (agora)

- [ ] As opções do Fastify e os hooks de segurança moram em `src/shared/http/http-server.ts` e valem para o `main.ts` **e** para o e2e. Opção de servidor posta direto no `main.ts` não é testada: P2.
- [ ] `requestTimeout` diferente de 0, `bodyLimit` pequeno (a API só recebe JSON pequeno), `trustProxy` desligado ou restrito ao IP/CIDR do proxy. `trustProxy: true` é P1 (o IP do rate limit vira header forjável).
- [ ] Nada de `insecureHTTPParser`, `requestIdHeader` sem validação, `--inspect` ou modo debug em produção.
- [ ] CORS desligado enquanto não houver front de outra origem; quando houver, allowlist explícita e nunca `origin: true` com `credentials: true` (P1).

## Banco e Redis (agora)

- [ ] `statement_timeout` e `idle_in_transaction_session_timeout` na conexão do pg (`PrismaService`): uma query presa não segura conexão e lock para sempre.
- [ ] Portas do `docker-compose.yml` só em `127.0.0.1`.
- [ ] URL, usuário e senha só pelo `.env` validado (`env.ts`).

## Armazenamento de fotos (agora)

- [ ] Cliente S3 com prazo de conexão e de resposta, e `throwOnRequestTimeout: true` (sem ele, o prazo só gera um aviso).
- [ ] Chamada ao armazenamento fora de transação do banco. Gravar: arquivo antes da linha. Apagar: linha antes do arquivo.
- [ ] Em produção, `STORAGE_ENDPOINT` e `IMAGES_PUBLIC_URL` com https, e a chave da API limitada a esse bucket.

## Quando houver deploy

**Imagem**

- [ ] Base com tag fixa e digest, multi-stage, `npm ci --omit=dev`, `NODE_ENV=production`.
- [ ] `USER node`, `COPY --chown=node:node`, `CMD` em forma exec, init leve, `.dockerignore` com `.env`, `.git` e `node_modules`.
- [ ] Nenhum segredo em `ARG`, `ENV` ou camada da imagem. Scan da imagem no CI.

**Execução**

- [ ] `cap-drop all`, `no-new-privileges`, sistema de arquivos só leitura, limites de memória e CPU, sem socket do Docker.
- [ ] Proxy reverso com TLS 1.2+ (preferência 1.3), HSTS e redirect; a API atrás dele com `trustProxy` apontando só para ele.
- [ ] Segredos injetados em runtime pelo orquestrador ou cofre, separados por ambiente, com rotação documentada.

**PostgreSQL**

- [ ] TLS (`sslmode=verify-full` na URL da aplicação) e `scram-sha-256`.
- [ ] Duas roles: a dona das tabelas, usada só pelo `prisma migrate deploy`, e a da aplicação, sem posse e sem `CREATE`, com `SELECT/INSERT/UPDATE/DELETE` e as sequências.
- [ ] `REVOKE CREATE ON SCHEMA public FROM PUBLIC`.

**Redis**

- [ ] Rede interna apenas, TLS (`rediss://`), usuário `default` desligado.
- [ ] Usuário da aplicação por ACL, sem `@dangerous`, sem `CONFIG`, com `-flushall -flushdb -swapdb`.

**Logs** (ASVS V16)

- [ ] Log estruturado em JSON, UTC, enviado para fora do container; eventos de segurança registrados (ver [security.md](security.md#logs-e-erros-v16)).
