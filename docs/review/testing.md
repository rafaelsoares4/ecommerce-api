# Testes (Jest 30, ts-jest, Testcontainers, supertest)

| Tipo | Onde | Roda com |
|---|---|---|
| Unitário (regras puras, services com dublês, guards, utilitários) | `src/**/*.spec.ts`, ao lado do código | `npm test` |
| Integração / e2e (HTTP + Postgres + Redis reais) | `test/**/*.e2e-spec.ts` | `npm run test:e2e` (precisa do Docker/Colima) |

Harness e2e: `test/support/test-app.ts` (`startTestApp`): sobe containers, roda `prisma migrate deploy` e importa o `AppModule` depois de definir o env.

## Regra do projeto

- [ ] **Feature nova entra com teste automatizado**, sem exceção. Sem teste é **P1**.
- [ ] **Bug em fluxo importante** entra com teste que reproduz a falha (falha antes, passa depois).
- [ ] Regra de negócio: unitário sobre a função pura, cobrindo caminho feliz, cada erro e as bordas (zero, limite, vazio, máximo).
- [ ] Rota nova: e2e cobrindo sucesso, 400 (entrada inválida), 401/403 (sem credencial / sem permissão), 404 e 409/422 quando existirem.
- [ ] Concorrência (estoque, publicação, refresh token): e2e que dispara as requisições em paralelo (`Promise.all`) e confere o estado final.
- [ ] Migração com CHECK ou constraint: e2e que tenta violar e confere o erro.

## Qualidade dos testes

- [ ] O teste falharia se o código estivesse errado. Assert que só confere `toBeDefined()` ou status sem olhar o corpo é P2.
- [ ] Um comportamento por teste, nome em português dizendo o comportamento (`'recusa publicar produto sem variante ativa'`).
- [ ] Testes independentes: cada um cria seus dados (slugs/SKUs únicos), sem depender da ordem.
- [ ] Sem `sleep`/`setTimeout` para esperar algo; aguardar a condição.
- [ ] Dublês (`jest.fn`) só nas fronteiras (repositório, gateway, relógio). Mockar a própria regra que está sendo testada não testa nada.
- [ ] Sem `.only`, `.skip` ou teste comentado.
- [ ] Relógio controlado (`jest.useFakeTimers` ou relógio injetado) em regra que depende de tempo (expiração de token).
- [ ] e2e fecha o app e os containers no `afterAll`.

## Fontes

Detalhes: [sources/testing.md](sources/testing.md). Jest 30 removeu aliases (`toBeCalled`, `toThrowError`): usar os nomes canônicos.

## Antes do commit

`npm run typecheck`, `npm run lint`, `npx prettier --check "{src,test}/**/*.ts"`, `npm test`. E `npm run test:e2e` quando a mudança toca banco, rotas, guards ou migrações.
