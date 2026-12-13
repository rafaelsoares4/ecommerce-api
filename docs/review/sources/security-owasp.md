# OWASP: o que as fontes oficiais dizem

Lido em 13/12/2026.

## API Security Top 10 (2023)

Fonte: [api-security.owasp.org](https://api-security.owasp.org/editions/2023/en/0x11-t10).

| Item | Como prevenir (resumo) |
|---|---|
| API1 BOLA | Toda função que recebe o id de um objeto confere se quem pediu pode acessá-lo. Comparar só o id do token com o parâmetro não cobre todos os casos. Ids aleatórios (UUID) e testes automáticos de autorização ajudam. |
| API2 Autenticação | Recuperação de senha com o mesmo rate limit e bloqueio do login. Reautenticar para trocar email ou senha. API key não autentica usuário. Credencial nunca vai na URL. |
| API3 Propriedades | Não serializar o objeto inteiro: escolher os campos de saída. Não ligar o corpo direto a campos internos (`role`, `total`, `blocked`). Validar também a resposta. |
| API4 Consumo de recursos | Limites de timeout, memória, upload, registros por página e operações por requisição. Rate limit, e limite de gasto em serviços pagos. |
| API5 Função | Negar por padrão e conceder por papel em cada função. Não confiar no caminho da URL. Testar outros métodos HTTP (um `DELETE` que contorna a regra). |
| API6 Fluxos sensíveis | Mapear fluxos que podem ser abusados (compra de estoque limitado, cupons, indicação) e protegê-los com rate limit por fluxo e detecção de automação. |
| API7 SSRF | URL vinda do cliente só com allowlist de origem, esquema e porta, sem seguir redirect e sem devolver a resposta crua. |
| API8 Configuração | TLS em tudo. Desligar métodos HTTP que não são usados. CORS e headers de segurança explícitos. `Cache-Control` em respostas sensíveis. Sem stack trace na resposta. |
| API9 Inventário | Saber quais versões e ambientes existem. Não usar dado de produção fora de produção. |
| API10 APIs de terceiros | Tratar a resposta de terceiros como entrada de usuário: validar, usar TLS, timeout e não seguir redirect às cegas. |

## Armazenamento de senha

Fonte: [Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

**Argon2id**
- Mínimo de **m = 19 MiB (19456 KiB), t = 2, p = 1**.
- Combinações equivalentes: 46 MiB com t = 1, 12 MiB com t = 3, 9 MiB com t = 4 ou 7 MiB com t = 5.

**Outros algoritmos**
- scrypt: N = 2^17, r = 8, p = 1.
- bcrypt só em sistema legado, com custo mínimo de 10 e senha de até **72 bytes**. Não fazer pré-hash com SHA sem cuidado.
- PBKDF2-HMAC-SHA256, quando FIPS for exigido: 600.000 iterações.

**Cuidados gerais**
- Salt único por senha, gerado por CSPRNG; as bibliotecas fazem isso.
- Pepper, se houver, fica fora do banco.
- O hash deve levar menos de 1 s no servidor, para não abrir um DoS no login.
- Guardar algoritmo e parâmetros junto do hash (formato PHC) e refazer o hash no próximo login quando os parâmetros mudarem.

## JWT

Fonte: [JSON Web Token Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_Cheat_Sheet.html).

**Algoritmo e chave**
- Fixar a lista de algoritmos aceitos na verificação. Nunca aceitar `none`, nem deixar o header escolher o algoritmo.
- Não confundir chave pública com segredo HMAC.
- O segredo HMAC é aleatório, tem pelo menos o tamanho da saída (**256 bits** para HS256) e nunca é uma senha.
- Não tirar a chave de verificação do próprio token (`jwk`, `jku`, `x5u`).

**Claims**
- Exigir `exp`, `iss` e `aud`. Muitas bibliotecas só conferem `iss` e `aud` quando recebem esses valores.
- Usar `typ` para separar tipos de token.

**Conteúdo e revogação**
- O payload é legível por qualquer um: nada sensível dentro dele.
- Para revogar JWT, usar uma denylist por `jti` e `iss` até o `exp`.

## Sessão e refresh token

Fonte: [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). Ela não cobre rotação de refresh token com detecção de reuso; essa parte do desenho do auth é decisão do projeto.

**O token**
- Ao menos 64 bits de entropia por CSPRNG; ao gerar o próprio token, **128 bits**.
- No servidor fica só um verificador (hash SHA-256), comparado em tempo constante.

**Ciclo de vida**
- Gerar um token novo a cada mudança de privilégio, principalmente no login, e invalidar o anterior.
- Expirar por inatividade e por tempo absoluto, no servidor.
- O logout invalida no servidor todos os tokens da mesma sessão.
- Pedir nova autenticação depois de trocar senha ou email, ou de recuperar a conta.

**No navegador**
- Cookie com `HttpOnly`, `Secure` e `SameSite`.
- Token nunca em `localStorage` nem na URL.
- `Cache-Control: no-store` em respostas sensíveis.
