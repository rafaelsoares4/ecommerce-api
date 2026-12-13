# Zod 4 e nestjs-zod 5

Pipe global: `AppValidationPipe` (`src/shared/http/validation.ts`), que responde 400 com `issues: [{ path, message }]`. DTOs com `createZodDto(schema)`.

## DTOs

- [ ] Toda entrada HTTP (body, query, params) tem DTO. Sem DTO é P2 (P1 se o valor vai para banco cru, arquivo ou outra API).
- [ ] Schemas **fechados**: objetos do Zod 4 descartam chaves desconhecidas por padrão (`z.object`). Para rejeitar, `z.strictObject`. Nunca `z.looseObject`/`.passthrough()` em entrada de usuário (mass assignment: P1 se a chave extra chega ao Prisma).
- [ ] O DTO não aceita campos que o cliente não pode definir: `id`, `status` controlado por máquina de estado, `role`, `createdAt`, `customerId` do dono (vem do token, não do corpo). Aceitar é **P1**.
- [ ] Limites em tudo: `.max()` em strings, arrays e números; `.int()` em centavos e quantidades; `.positive()`/`.nonnegative()` onde couber. String ou array sem máximo é P2.
- [ ] Normalização na borda: `.trim()`, `.toLowerCase()` em email, `.toUpperCase()` em SKU, antes das regras.
- [ ] Formatos do Zod 4 como funções de topo: `z.email()`, `z.uuid()`, `z.url()`, `z.iso.datetime()` (as formas `z.string().email()` estão obsoletas no 4).
- [ ] Query string chega como texto: `z.coerce.number().int()` para números, com `default` e `max` (ex.: `limit`). Booleano de query **não** usar `z.coerce.boolean()` (`"false"` vira `true`); usar `z.enum(['true','false']).transform(...)` ou `z.stringbool()`.
- [ ] Mensagens de erro em português nas regras que o cliente final vê, pelo parâmetro `error` (`{ error: '...' }` ou string); `message` ainda funciona no 4, mas está obsoleto; `invalid_type_error`, `required_error` e `errorMap` foram removidos.
- [ ] `.default(x)`: `x` já no formato de saída (não passa pela validação); `.prefault(x)` quando precisa validar.
- [ ] Inteiros com `z.int()` (inteiro seguro) ou `z.number().int()`; nada de `.safe()`.
- [ ] Chaves de `z.record` com transformação (`trim`, `toLowerCase`) podem colidir e o último valor vence: conferir duplicatas antes (ver `selectionSchema` no catálogo).
- [ ] Atualização parcial (`PATCH`) com `.partial()` e conferência de que pelo menos um campo veio, quando fizer sentido.
- [ ] `refine`/`superRefine` para regras entre campos (ex.: combinação de opções); regra que depende do banco **não** fica no DTO, fica no service.

Detalhes e fontes: [sources/zod-typescript.md](sources/zod-typescript.md).

## Env

- Toda variável nova entra em `src/shared/config/env.ts` (schema Zod) **e** no `.env.example`, com teste em `env.spec.ts` se tiver regra.
- Segredos: tamanho mínimo e recusa de valores de exemplo (ver `ADMIN_API_KEY_PLACEHOLDER`).
- Números e booleanos do ambiente com `z.coerce`/`z.stringbool()`.

## Tipos

- O tipo vem do schema (`z.infer` ou a classe do `createZodDto`). Interface escrita à mão que repete o schema é P3 (P2 se divergiu).
- Validar também dado **de saída** de sistemas externos (resposta de gateway, payload de webhook) com Zod antes de usar.
