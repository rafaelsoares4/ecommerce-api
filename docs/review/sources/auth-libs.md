# JWT e argon2: o que o código e a doc oficial dizem

Lido em 14/12/2026, nos READMEs e nos tipos dos pacotes instalados (`node_modules`): [@nestjs/jwt 11.0.2](https://github.com/nestjs/jwt), [jsonwebtoken 9.0.3](https://github.com/auth0/node-jsonwebtoken) e [@node-rs/argon2 2.2.2](https://github.com/napi-rs/node-rs/tree/main/packages/argon2). As regras de segurança que valem por cima destas APIs estão em [security-owasp.md](security-owasp.md).

## @nestjs/jwt e jsonwebtoken

**Versão**
- O `@nestjs/jwt` 12 é só ESM (`"type": "module"`). Este projeto compila para CommonJS, então fica no **11.0.x**, que usa o `jsonwebtoken` 9.

**Configuração**
- O `JwtModule` aceita `signOptions` e `verifyOptions` no registro. O `JwtService.verifyAsync(token)` sem opções usa as `verifyOptions` do módulo: o algoritmo, o emissor e a audiência ficam fixados num lugar só (`shared/auth/auth.module.ts`).
- Opções passadas na chamada podem trocar o `secret` e as chaves, mas não um `secretOrKeyProvider`.

**O que o `verify` confere, e o que não confere**
- `algorithms`: sem a lista, o jsonwebtoken escolhe pelo tipo da chave (para segredo HMAC, a família HS). Com a lista, recusa qualquer `alg` fora dela. Token sem assinatura (`alg: none`) só passa se `none` estiver na lista.
- `audience` e `issuer`: conferidos só quando estão nas opções de verificação.
- `exp`: conferido **só quando o token traz a claim**. Um token sem `exp`, assinado com o segredo certo, não expira. Por isso a aplicação exige `exp` no schema das claims.
- `clockTolerance` dá folga em segundos para `exp` e `nbf`. O projeto não usa folga, porque é um processo só.
- `ignoreExpiration: true` desliga a expiração: nunca usar.
- `complete: true` devolve header e assinatura junto com o payload.

**Assinatura**
- `expiresIn` em número são segundos; em string segue o formato do pacote `ms` ("15m").
- Para RSA, chave com menos de 2048 bits é recusada, a menos que `allowInsecureKeySizes` esteja ligado.
- O README do `@nestjs/jwt` recomenda passar um `KeyObject` (`createSecretKey`) como segredo, por desempenho. É opcional.

## @node-rs/argon2

**Padrões da versão 2.2**
- O algoritmo padrão é o argon2id, com `memoryCost` 19456 KiB (19 MiB), `timeCost` 2 e `parallelism` 1. É o mínimo recomendado pela OWASP. O projeto passa os valores explicitamente, para uma mudança de padrão do pacote não mudar a política sem aviso.
- O sal é gerado pelo pacote (16 bytes), e o hash sai no formato PHC, com algoritmo, versão e parâmetros. O `verify` lê os parâmetros do próprio hash, então subir a política não invalida as senhas antigas.

**API**
- `hash` e `verify` são assíncronos e rodam fora da thread principal. As versões `Sync` bloqueiam o event loop e não devem ser usadas em rota HTTP.
- `verify` com um hash malformado **lança erro**, não devolve `false`. A aplicação trata o erro como senha errada.
- `parseOptions(hash)` devolve os parâmetros do hash e serve para o "precisa refazer o hash": no login certo, comparar com a política atual e regravar se for diferente. O projeto ainda não faz isso; entra quando a política mudar.
- Os enums `Algorithm` e `Version` são `const enum` declarados no `.d.ts`. Com `isolatedModules` (este projeto), não dá para usar `Algorithm.Argon2id` como valor; usar o número (`2`) com o tipo.
- `memoryCost` é por thread: muitos logins simultâneos multiplicam a memória (19 MiB cada). O rate limit do login também protege isso.
