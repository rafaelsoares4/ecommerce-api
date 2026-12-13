# Zod 4, TypeScript 5.9 e typescript-eslint: o que as docs oficiais dizem

Lido em 13/12/2026.

## Zod 4

Fontes: o [changelog do v4](https://zod.dev/v4/changelog), a [referência da API](https://zod.dev/api) e a página sobre [mensagens de erro](https://zod.dev/error-customization).

**Mensagens de erro**
- Use o parâmetro `error`. O `message` ainda funciona, mas está obsoleto, e `invalid_type_error`, `required_error` e `errorMap` foram removidos.
- O `error` do schema **vence** o que é passado em `.parse(x, { error })`. No v3 era o contrário.

**API obsoleta ou removida**
- No `ZodError`, `.format()` e `.flatten()` estão obsoletos; use `z.treeifyError()` e `.issues`. Já `.formErrors` e `.errors` foram removidos.
- Formatos: use `z.email()`, `z.uuid()`, `z.url()` e `z.iso.datetime()`, em vez de `z.string().email()` e afins. O `.ip()` foi substituído por `z.ipv4()` e `z.ipv6()`.
- Objetos: `.strict()` e `.passthrough()` estão obsoletos; use `z.strictObject()` e `z.looseObject()`. O `.merge()` também; use `.extend()` ou spread de `.shape`.
- `z.nativeEnum()` está obsoleto; use `z.enum()` com um enum TypeScript ou um array `as const`.
- O `z.record()` exige dois argumentos. Com chave `z.enum`, todas as chaves passam a ser obrigatórias; use `z.partialRecord()` para torná-las opcionais.
- Os códigos `invalid_enum_value` e `invalid_literal` viraram `invalid_value`.

**Comportamento que mudou**
- `z.number()` recusa `Infinity`. Para inteiros seguros, prefira `z.int()`.
- `z.uuid()` segue a RFC (confere os bits de variante e versão). Para aceitar qualquer formato 8-4-4-4-12, use `z.guid()`.
- `.default(x)` devolve `x` **sem passar pela validação**, então `x` precisa estar no formato de saída. Para validar o padrão, use `.prefault()`.
- `.default()` dentro de um objeto preenche a chave mesmo quando ela não veio.
- `z.coerce.*` aceita entrada `unknown`.
- `z.coerce.boolean()` converte a string `"false"` em `true`. Para env e query string, use `z.stringbool()`.
- `z.coerce.string()` converte `null` em `"null"`.
- `z.any()` e `z.unknown()` em objeto tornam a chave obrigatória (em runtime, a partir da 4.4).
- `.refine()` não estreita o tipo, e exceção lançada dentro dele não é capturada pelo Zod. Transforms também não devem lançar; registre um issue no contexto.

**Objetos e formatos**
- `z.object()` descarta chaves desconhecidas **em silêncio**; para recusar, use `z.strictObject()`.
- `z.iso.datetime()` recusa offset (`+02:00`) se não receber `{ offset: true }`.
- `z.date()` não aceita string.
- `z.enum()` precisa de array literal ou `as const`; um `string[]` comum perde os valores.

**Segurança dos erros**
- O `reportInput` vem desligado por padrão, para não levar dado sensível para as mensagens de erro e os logs.

## TypeScript

Fontes: [tsconfig](https://www.typescriptlang.org/tsconfig/#strict) e a [referência de módulos](https://www.typescriptlang.org/docs/handbook/modules/reference.html).
- `strict` liga, entre outras, `strictNullChecks` e `useUnknownInCatchVariables` (o erro do `catch` é `unknown`). Versões novas podem adicionar verificações a ele.
- `strictFunctionTypes` não vale para métodos declarados com sintaxe de método, que continuam bivariantes.
- Opções fora do `strict` que valem avaliar:
  - `noUncheckedIndexedAccess`: acesso por índice vira `T | undefined`;
  - `exactOptionalPropertyTypes`;
  - `noImplicitReturns`;
  - `noUnusedLocals`.
- `isolatedModules`: reexportar um tipo exige `export type`. `import type` é sempre apagado na compilação.
- `module: nodenext`: em ESM, imports relativos precisam da extensão `.js`. Em CJS (o caso deste projeto), a extensão é opcional; o projeto mapeia `.js` no Jest. O `paths` não altera o JS gerado.

## typescript-eslint

Fontes: as regras [no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/) e [no-misused-promises](https://typescript-eslint.io/rules/no-misused-promises/).
- `no-floating-promises` exige `await`, `return`, `.catch(handler)` ou `void`. Também acusa um array de promises sem `Promise.all`. O `void` silencia a regra, mas **não trata a rejeição**, então revise cada `void` à mão.
- `no-misused-promises` acusa:
  - função `async` onde se espera retorno `void`, como `forEach(async …)` e listeners;
  - promise usada em condição;
  - spread de uma promise.

  O projeto usa `recommendedTypeChecked`, que já inclui essa regra.
