# Jest 30, Testcontainers e testes no Nest: o que as docs oficiais dizem

Lido em 13/12/2026.

## Jest 30

Fontes: o [guia de upgrade](https://jestjs.io/docs/upgrading-to-jest30), [testes assíncronos](https://jestjs.io/docs/asynchronous), [timer mocks](https://jestjs.io/docs/timer-mocks) e [mock functions](https://jestjs.io/docs/mock-functions).

**O que mudou no 30**
- Os aliases de matchers foram removidos: use `toHaveBeenCalled`, `toHaveBeenCalledWith` e `toThrow`, e não `toBeCalled` nem `toThrowError`.
- A flag `--testPathPattern` virou `--testPathPatterns`.
- Os tipos de `toHaveBeenCalledWith` agora conferem os argumentos.
- Propriedades não enumeráveis ficam de fora dos matchers de objeto.
- O caminho em `jest.mock` precisa da capitalização exata. No macOS ela não faz diferença, mas no Linux do CI faz.

**Testes assíncronos**
- `await` ou `return` em toda promise do teste. Sem isso, o teste termina antes e não vê a falha.
- Para testar erro, prefira `await expect(p).rejects…`. Com `try/catch`, use `expect.assertions(n)`.
- Não misture `done` com uma função que retorna promise.

**Relógio falso**
- `jest.useFakeTimers()` vale para o arquivo inteiro. Volte ao relógio real com `useRealTimers()` no `afterEach`.
- Use `advanceTimersByTime` para avançar o tempo.
- Use as versões `…Async` quando houver promises entre os timers.
- Evite o relógio falso em testes com containers, porque ele trava as esperas de I/O.

**Mocks**
- Faça mock só nas fronteiras (rede, relógio, repositório), nunca na regra que está sendo testada.
- Para limpar entre testes:
  - `clearAllMocks` zera as chamadas;
  - `resetAllMocks` zera também as implementações;
  - `restoreAllMocks` só restaura `spyOn` e `replaceProperty`.
- `spyOn` chama a implementação original quando não recebe outra.
- Retornos `…Once` que sobram passam para o próximo teste.

## Testcontainers

Fontes: [node.testcontainers.org](https://node.testcontainers.org/) e o [módulo PostgreSQL](https://node.testcontainers.org/modules/postgresql/).

**Conexão e espera**
- Use o host e a porta mapeados (`getConnectionUri()`), nunca uma porta fixa.
- Prefira os módulos prontos (`@testcontainers/postgresql`, `@testcontainers/redis`).
- A espera padrão é o healthcheck da imagem ou as portas abertas, com até 60 s. O timeout do `beforeAll` precisa ser maior que isso.
- Feche os clientes antes de parar os containers.

**Limpeza**
- O Ryuk remove os containers se o processo morrer. Não o desligue sem motivo.

**Reuso e isolamento**
- Com `withReuse()`, o estado do banco é compartilhado. O isolamento passa a depender dos próprios testes (dados únicos, ou `snapshot()` e `restoreSnapshot()` com as conexões fechadas).

## Testes no Nest

Fonte: [fundamentals/testing](https://docs.nestjs.com/fundamentals/testing).

**Montagem do app**
- `compile()` é assíncrono. Use `get()` para singletons e `resolve()` para providers transient ou REQUEST.
- O app HTTP só existe depois de `createNestApplication()` e `await app.init()`.
- Com Fastify, passe o `FastifyAdapter` e chame `await app.getHttpAdapter().getInstance().ready()`. O harness do projeto já faz isso.
- `await app.close()` no `afterAll`.

**Trocar dependências**
- Troque dependências com `overrideProvider(…).useValue`.
- Guards e pipes globais (`APP_GUARD`) só podem ser trocados se registrados com `useExisting` apontando para um provider concreto.
- `overrideModule` com módulo dinâmico precisa da mesma referência usada no `imports`.
