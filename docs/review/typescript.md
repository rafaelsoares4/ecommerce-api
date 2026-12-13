# TypeScript 5.9 (strict, nodenext)

Config: `strict`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `module: nodenext`, `isolatedModules`. Lint: `typescript-eslint` `recommendedTypeChecked` + `no-floating-promises`.

## Tipos

- [ ] Sem `any` em código de produção. Dado externo entra como `unknown` e é estreitado (Zod, type guard). `as any` / `as unknown as T` para calar o compilador é P2 (P1 se esconde um bug).
- [ ] `as` (asserção) só quando o tipo já foi garantido por outra via e com o porquê óbvio ou comentado. Preferir `satisfies` para conferir literais (`satisfies Prisma.ProductInclude`).
- [ ] Non-null `!` só com garantia local visível. `array[0]!` depois de checar `length` é ok; `find(...)!` é P2.
- [ ] Uniões discriminadas e `switch` exaustivo (`const _exhaustive: never = x`) para estados e transições.
- [ ] Tipos derivados da fonte: `z.infer<typeof schema>`, `Prisma.XGetPayload<...>`, `as const` + `(typeof X)[number]`. Duplicar à mão um tipo que pode ser derivado é P3 (P2 se já divergiu).
- [ ] `import type` para o que é só tipo (exigência do `isolatedModules`).
- [ ] Imports relativos sem extensão ou com `.js`, conforme o padrão do arquivo vizinho; nada de `.ts` no import.
- [ ] Objeto usado como dicionário de chaves vindas de fora (corpo, query, banco): `Object.hasOwn`, `Map` ou `Object.create(null)`. `key in obj` e `obj[key]` enxergam o protótipo (`constructor`, `toString`).

## Assíncrono

- [ ] Toda Promise é aguardada, retornada ou explicitamente descartada com `void` e tratamento de erro. Promise solta é **P1** (o lint pega; se o lint foi desligado na linha, conferir o motivo).
- [ ] Operações independentes em paralelo com `Promise.all`; dependentes em sequência. `await` dentro de `for` sobre dados independentes é P3 (P2 se for caminho quente).
- [ ] `Promise.all` com efeitos colaterais: se um falhar, os outros continuam; dentro de transação isso pode deixar estado parcial. Preferir sequência ou `$transaction`.
- [ ] Timeouts em chamadas externas (rede, Redis, gateway). Espera sem limite é P2.

## Erros

- [ ] Lançar `Error` (ou subclasses), nunca string ou objeto solto.
- [ ] `catch (error)` trata `error` como `unknown`; não engole erro sem log nem rethrow. `catch {}` vazio é P1 se esconder falha de gravação.
- [ ] Erros de domínio pelas classes de `shared/errors`, com mensagem em português para o cliente e sem detalhe interno (stack, SQL, nome de tabela).

## Estilo e legibilidade

- Funções pequenas, com nome que diz o que fazem; parâmetros nomeados (objeto) a partir de 3 argumentos ou quando há booleanos.
- `const` por padrão; sem mutação de argumento recebido.
- Datas em UTC (`Date`, `timestamptz`). Nada de `new Date('2026-01-01')` sem fuso definido em regra de negócio.
- Números: centavos são `number` inteiro; `Number.isSafeInteger` nas bordas. Nada de `parseFloat` em dinheiro.
- Comentários explicam o **porquê** (regra, armadilha), não o que a linha faz. JSDoc curto em funções exportadas não óbvias.
- Código morto, `console.log` e `TODO` sem contexto não entram.
