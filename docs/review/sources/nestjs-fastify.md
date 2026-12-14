# NestJS 11 e Fastify 5: o que as docs oficiais dizem

Lido em 13/12/2026. As páginas do Nest mostram a versão 12, e o que é só do 12 está marcado.

## Nest

**Ciclo da requisição** ([guards](https://docs.nestjs.com/guards), [pipes](https://docs.nestjs.com/pipes))
- A ordem é middleware → guards → interceptors (antes) → pipes → handler → interceptors (depois). Exceções em qualquer etapa passam pelos filtros.
- Um guard que retorna `false` gera 403. Para responder 401, ele precisa lançar `UnauthorizedException`.
- Vários `APP_GUARD` rodam na ordem em que foram registrados. `useGlobal*()` fora de módulo não tem injeção de dependência; prefira os tokens `APP_*`.
- O exemplo de roles da doc lê `request.user`, que outro guard precisa ter preenchido antes. Confira a origem e a ordem.

**Escopos** ([injection-scopes](https://docs.nestjs.com/fundamentals/injection-scopes))
- Singleton é o padrão e o recomendado.
- O escopo REQUEST **sobe pela cadeia**: quem injeta um provider REQUEST também vira REQUEST. Os hooks de ciclo de vida não rodam em classes REQUEST.
- Para guardar dado por requisição (usuário, tenant), a doc sugere `AsyncLocalStorage`, mantendo os providers singleton.

**Filtros** ([exception-filters](https://docs.nestjs.com/exception-filters))
- Uma exceção que não é `HttpException` vira 500 genérico.
- `HttpException` com objeto substitui o corpo inteiro da resposta: confira se não vaza nada.
- Um `Error` aninhado num objeto é serializado, com headers e stack. Passe o erro em `cause`, que nunca vai para a resposta.
- Os filtros não pegam erro de promise solta nem de `setTimeout`.
- Exceção lançada em middleware só chega aos filtros globais.

**Ciclo de vida** ([lifecycle-events](https://docs.nestjs.com/fundamentals/lifecycle-events))
- Os hooks de shutdown só rodam com `enableShutdownHooks()`, que vem desligado. O projeto liga em `main.ts`.
- `app.close()` não encerra o processo: timers e intervals ativos o mantêm vivo.

**Fastify no Nest** ([performance](https://docs.nestjs.com/techniques/performance))
- Middleware no Fastify recebe o `req`/`res` cru do Node, roda antes do parse do body e não tem `params`. Validação que precisa do corpo vai em guard ou pipe.
- Use `reply.status().send()`. O `response.json()` dos exemplos com Express quebra aqui.
- Por padrão o Fastify escuta só em localhost; dentro de um container isso impede qualquer conexão de fora, daí o `host: '0.0.0.0'` no `listen`.

**Segurança** ([helmet](https://docs.nestjs.com/security/helmet), [rate-limiting](https://docs.nestjs.com/security/rate-limiting))
- No Nest 11, os headers de segurança vêm de `@fastify/helmet` via `app.register`. O `app.useSecurityHeaders()` é **só do 12**.
- `@nestjs/throttler`:
  - o `ttl` é em **milissegundos** (`ttl: 60` são 60 ms);
  - o módulo não limita nada sem o `ThrottlerGuard` registrado;
  - a contagem padrão fica em memória, separada em cada réplica;
  - atrás de proxy, o tracker precisa do `trustProxy`. Não use `req.ips[0]`, que no Fastify é o proxy.

## Fastify 5

Fontes: o [guia de migração para o v5](https://fastify.dev/docs/latest/Guides/Migration-Guide-V5/) e a [referência do Server](https://fastify.dev/docs/latest/Reference/Server/).

**O que mudou no v5**
- Exige Node 20 ou mais novo, e `listen()` só aceita objeto (`{ port, host }`).
- `request.params` não tem prototype: use `Object.hasOwn`.
- `decorateRequest` com objeto ou array é proibido, porque o valor seria compartilhado entre requisições.
- `reply.redirect(url, code)` inverteu a ordem dos argumentos.
- `request.routeOptions` substitui `routerPath`, `routeConfig` e as outras propriedades antigas.

**Padrões das opções do servidor**

| Opção | Padrão | Observação |
|---|---|---|
| `bodyLimit` | 1 MiB | |
| `trustProxy` | `false` | `true` confia em qualquer proxy, o que é inseguro. |
| `requestTimeout` | 0, sem limite | A doc recomenda um valor quando não há proxy reverso, por causa de DoS. |
| `connectionTimeout` | 0 | |
| `keepAliveTimeout` | 72 s | |
| `return503OnClosing` | `true` | |
| `requestIdHeader` | `false` | Ligado, o cliente escolhe o id sem validação. |
| `onProtoPoisoning`, `onConstructorPoisoning` | `'error'` | |
| `caseSensitive` | `true` | |
| `ignoreTrailingSlash` | `false` | |
| `maxParamLength` | 100 | |
| `handlerTimeout` | 0 | Quando ligado, responde 503, mas o handler continua rodando. Cancele pelo `request.signal`. |
