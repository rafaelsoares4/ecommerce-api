# NestJS 11 sobre Fastify 5

Versões travadas: Nest 11 (o 12 é só ESM e o `nestjs-zod` não suporta), Fastify `~5.12`. Adapter: `@nestjs/platform-fastify`.

## Módulos e injeção

- [ ] Provider declarado no módulo que o usa; exportado **só** se outro módulo precisar (e então é a API pública do módulo).
- [ ] Sem import circular entre módulos. `forwardRef` é sinal de fronteira errada: P2, e explicar.
- [ ] Injeção pelo construtor com `private readonly`. Nada de `new Service()` à mão em código de produção.
- [ ] Interfaces (portas) injetadas por token (`Symbol` ou string constante) + `@Inject(TOKEN)`, porque interface some em runtime.
- [ ] Providers são singletons: **nenhum estado por requisição em campo de classe** (usuário atual, cache mutável sem controle). Estado de request em singleton é **P1** (vaza entre usuários).
- [ ] Recursos com ciclo de vida (conexão Redis, Prisma) fecham em `onModuleDestroy` / `enableShutdownHooks`.

## Controllers

- [ ] Rota fina: DTO entra, service resolve, retorno sai. Sem lógica, sem Prisma.
- [ ] `@Body()`, `@Query()`, `@Param()` sempre tipados com DTO Zod (`createZodDto`). Parâmetro cru (`@Param('id') id: string`) sem validação é P2 (P1 se vai para SQL cru).
- [ ] Status: `@HttpCode(204)` em ação sem corpo, `@HttpCode(200)` em POST que não cria (login, refresh, ações).
- [ ] Não usar `@Res()` (desliga o fluxo do Nest: interceptors, serialização). Se precisar, `passthrough: true` e justificar.
- [ ] Não retornar entidade do Prisma direto: passar por uma view/serializador, para não vazar campo.
- [ ] Rotas `admin/*` em controller separado com `@RequirePermissions` na classe.

## Guards, pipes, filtros, interceptors

- Globais registrados no `AppModule` com `APP_GUARD`, `APP_PIPE`, `APP_FILTER` (assim têm injeção), não com `app.useGlobal*` no `main.ts`.
- Ordem dos guards globais importa: autenticação antes de autorização. Guard novo global precisa estar na posição certa.
- [ ] Guard não lança erro genérico: `UnauthorizedException` (401) para quem não se identificou, `ForbiddenException` (403) para quem não pode.
- [ ] Metadata lida com `Reflector.getAllAndOverride` olhando método **e** classe.
- [ ] Filtro de exceção não expõe stack nem mensagem interna em erro 500; loga com contexto.

## Fastify

- [ ] Plugins Fastify (`@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, `@fastify/cookie`) registrados com `app.register(...)` antes do `listen`; plugins Express (`helmet`, `cors` do Express, `cookie-parser`) **não funcionam** aqui.
- [ ] Tipos de request: `FastifyRequest` / `FastifyReply` (não os do Express). Campos novos no request entram por *declaration merging* (`declare module 'fastify'`), como o `principal`.
- [ ] `bodyLimit` padrão de 1 MiB; upload ou webhook com corpo maior exige limite explícito na rota.
- [ ] Rota que recebe imagem: `@RouteConfig(IMAGE_UPLOAD)` e `readImageUpload(request)` no controller. `@Body()` ali não serve: o corpo é um stream, e o pipe Zod o recusaria.
- [ ] Webhook que valida assinatura precisa do **corpo cru**: `@RouteConfig(RAW_BODY)` na rota (`shared/http/http-server.ts`), que entrega o corpo como Buffer. O `rawBody: true` do Nest não funciona aqui, porque a aplicação sobe com `bodyParser: false`. Nunca reserializar o JSON para conferir a assinatura.
- [ ] `listen({ port, host: '0.0.0.0' })` (dentro de container, `localhost` não recebe conexão).
- [ ] `requestTimeout` padrão é 0 (sem limite): sem proxy reverso na frente, definir um valor.
- [ ] `@nestjs/throttler`: `ttl` em **milissegundos**; sem `ThrottlerGuard` registrado nada é limitado; contagem em memória é por réplica.
- [ ] `decorateRequest` só com função/getter (objeto seria compartilhado entre requisições).
- [ ] `trustProxy` só ligado quando houver proxy conhecido; com ele ligado, `request.ip` vem do `X-Forwarded-For`. Rate limit por IP sem isso conta o IP do proxy.

Detalhes e fontes: [sources/nestjs-fastify.md](sources/nestjs-fastify.md). A doc online é do Nest 12: conferir se a API existe no 11.

## Config

- Variável de ambiente só por `ConfigService<Env, true>` / `env.ts` validado com Zod. `process.env.X` espalhado no código é P2 (P1 se for segredo com fallback).
- Segredo nunca com valor padrão no código.

## Logs

- Logger do Nest (`new Logger(Classe.name)`), não `console.log`.
- Nunca logar senha, token, hash, chave, corpo inteiro de requisição de auth ou dado pessoal completo (CPF, telefone): P1.
