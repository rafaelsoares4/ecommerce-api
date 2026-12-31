# OWASP: o que as fontes oficiais dizem

Lido em 13/12/2026 (API Top 10, senha, JWT, sessão) e em 18/12/2026 (ASVS 5.0 e as demais cheat sheets).

## ASVS 5.0.0: o padrão de verificação

Fonte: capítulos em [github.com/OWASP/ASVS, tag v5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0/en) (arquivos `0x03-What-is-the-ASVS.md` e `0x1N-V*.md`). Os IDs abaixo são os da 5.0.0; a 4.x numerava diferente.

**Níveis**
- **L1**: cerca de 20% dos requisitos, as defesas básicas.
- **L2**: o nível que a maioria das aplicações deveria buscar. Cumprir L2 é cumprir todos os L1 e L2 (cerca de 70% do total).
- **L3**: o restante, defesa em profundidade para o máximo de segurança.
- O padrão não impõe nível: a escolha vem da análise de risco. Ele não cita pagamentos nem dados pessoais por nome; **L2 como alvo deste projeto é decisão nossa**, por guardar dados pessoais (LGPD) e mover dinheiro.

**Capítulos**: V1 encoding e sanitização; V2 validação e lógica de negócio; V3 front-end web; V4 API e web service; V5 arquivos; V6 autenticação; V7 sessão; V8 autorização; V9 tokens autocontidos; V10 OAuth/OIDC; V11 criptografia; V12 comunicação segura; V13 configuração; V14 proteção de dados; V15 código e arquitetura; V16 logs e erros; V17 WebRTC. Não se aplicam aqui: V3, V5, V10 e V17. V6, V11 e V15 não foram relidos nesta rodada (o auth seguiu as cheat sheets de senha, JWT e sessão).

**Requisitos L1/L2 que pesam numa API JSON** (paráfrase)

| Capítulo | Requisitos |
|---|---|
| V1 | 1.2.4 SQL só parametrizado, e nome de coluna (ORDER BY) nunca vem da entrada. 1.2.5 sem comando de SO com entrada. 1.3.2 sem `eval`. 1.3.6 (L2) SSRF: allowlist de protocolo, host e porta nas chamadas externas. 1.5.2 (L2) deserialização com tipos permitidos. |
| V2 | 2.1.1 regras de validação de cada dado documentadas. 2.1.3 (L2) limites de negócio documentados, por usuário e globais. 2.2.1 validação positiva (allowlist, faixa, schema) em toda entrada. 2.2.2 validação no serviço confiável. 2.2.3 (L2) combinações coerentes (preço, quantidade, moeda). 2.3.1 fluxo só na ordem prevista (carrinho → pedido → pagamento). 2.3.2 (L2) limites de negócio aplicados. 2.3.3 (L2) operação de negócio inteira ou rollback. 2.3.4 (L2) lock de negócio sobre recurso limitado (estoque). 2.4.1 (L2) anti-automação nas funções caras ou abusáveis. |
| V4 | 4.1.1 `Content-Type` coerente com charset. 4.1.3 (L2) headers de proxy (`X-Forwarded-*`) não podem ser forjados pelo cliente. 4.2.1 (L2) fronteira de mensagem HTTP correta (request smuggling). |
| V7 | 7.2.1–7.2.4 token verificado no servidor, gerado por CSPRNG com ≥ 128 bits, novo a cada login. 7.3.1/7.3.2 (L2) inatividade e vida máxima, documentadas (7.1.1). 7.4.1 após logout o token não vale mais; 7.4.2 desativar conta encerra as sessões. 7.4.3 (L2) oferecer encerrar as outras sessões ao trocar a senha. 7.5.1 (L2) reautenticar antes de trocar email ou telefone. |
| V8 | 8.1.1 regras de autorização documentadas. 8.2.1 função só com permissão explícita. 8.2.2 dado só de quem pode (BOLA). 8.2.3 (L2) campo só de quem pode (mass assignment). 8.3.1 decisão no servidor. |
| V9 | 9.1.1–9.1.3 assinatura verificada antes, algoritmos fixos, chave configurada. 9.2.1 `exp`/`nbf`. 9.2.2 (L2) tipo do token. 9.2.3 (L2) `aud`. |
| V12 | 12.2.1 TLS em toda conexão com o cliente. 12.3.1/12.3.2 (L2) TLS também para banco, Redis e serviços externos, validando o certificado. |
| V13 | 13.2.1–13.2.3 (L2) credenciais por componente, mínimo privilégio, nada de credencial padrão. 13.2.4 (L2) allowlist de destinos de saída. 13.3.1 (L2) segredos fora do código e dos artefatos de build. 13.4.2 (L2) sem modo debug em produção. 13.4.4 (L2) sem `TRACE`. 13.4.5 (L2) docs da API e monitoramento só expostos de propósito. |
| V14 | 14.1.1 (L2) dados sensíveis classificados. 14.2.1 dado sensível nunca na URL. 14.2.2 (L2) dado sensível fora de cache do servidor, ou expirado. 14.3.2 (L2) `Cache-Control: no-store` em resposta com dado sensível. |
| V16 | 16.2.1–16.2.5 (L2) log com quando, onde, quem e o quê, em UTC, estruturado, sem credencial nem dado de pagamento. 16.3.1–16.3.4 (L2) logar autenticações (sucesso e falha), falhas de autorização, tentativas de burlar regra de negócio e erros inesperados. 16.4.1 (L2) sem injeção em log. 16.5.1 (L2) erro genérico para o cliente. 16.5.3 (L2) falhar fechado. |

O ASVS não tem requisito específico sobre assinatura de webhook; vale a seção Webhooks, abaixo.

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

## Validação de entrada

Fonte: [Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html).

- Validar a **sintaxe** (tipo, tamanho, faixa) e a **semântica** (faz sentido nesta operação: quantidade aceitável, data final depois da inicial).
- Allowlist do que é aceito; nada de tentar reconhecer o malicioso ou "limpar" a entrada.
- Limite de tamanho **antes** do parse (corpo, profundidade); o schema depois do parse não protege contra consumo de recursos.
- Schema estrutural: campos obrigatórios e aceitos explícitos, arrays com mínimo e máximo, objetos aninhados validados.
- Entrada inválida é rejeitada, nunca processada pela metade.
- Regex casando o valor inteiro, depois do limite de tamanho, sem backtracking excessivo.
- Unicode: uma política de normalização, aplicada antes de validar, guardar e comparar.
- Links absolutos (email, reset de senha) montados da configuração, nunca de `Host` ou `X-Forwarded-*`.
- Validação no cliente não conta; dado de fila ou fonte interna também é validado.

## Mass assignment

Fonte: [Mass Assignment Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html).

- DTO de entrada só com os campos que o usuário pode mudar; nunca ligar o corpo à entidade ou ao modelo do banco.
- Allowlist de campos, não denylist (um campo sensível novo fica gravável por esquecimento).
- O DTO não substitui a checagem de autorização sobre o objeto.

## REST

Fonte: [REST Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

- HTTPS em tudo; autorização em cada endpoint e em cada método (um `DELETE` não herda a liberação do `GET`).
- Método não permitido: 405. Corpo com `Content-Type` fora do contrato: 415. Corpo grande demais: 413.
- Resposta sempre `application/json`; nunca copiar o `Accept` para o `Content-Type`.
- Headers para API: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security` (onde há TLS) e, para resposta aberta num navegador, `Content-Security-Policy: frame-ancestors 'none'` e `X-Frame-Options: DENY`.
- CORS desligado quando não há chamada de outra origem.
- Status: 401 sem credencial válida, 403 sem permissão, 404, 400, 429, 500 sem detalhe interno.
- Fluxo em etapas (checkout) como máquina de estados no servidor; transição inválida é recusada.

## Logs e erros

Fontes: [Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) e [Error Handling](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html).

- **Logar**: falhas de validação (com contexto curto, sem o corpo), autenticações com sucesso e falha, falhas de autorização e de token, erros da aplicação e de terceiros, ações de alto risco e tentativas de pular etapa ou passar de limite. Em pedido e pagamento: usuário, recurso, ação, resultado e motivo.
- **Nunca logar**: senha, segredo, access ou refresh token (hash, se precisar correlacionar), header `Authorization`, dado de cartão, string de conexão, chave. Dado pessoal só na medida da finalidade.
- Log estruturado (JSON), sem CR/LF vindo da entrada, valores com tamanho limitado; falha do log não derruba a aplicação.
- Handler global: resposta genérica ao cliente (sem stack, framework, versão, SQL ou caminho), detalhe só no log. A página sugere o formato RFC 9457 (`application/problem+json`); é recomendação, não requisito.

## Segredos

Fonte: [Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html). A parte final da página veio resumida pela ferramenta de leitura.

- Nada de segredo no código, na imagem (`ENV`/`ARG` do Docker ficam no histórico) ou no log.
- Variável de ambiente é aceitável sem opção melhor, mas vaza para processos filhos e dumps; o preferível é injeção em runtime pelo orquestrador ou por um cofre.
- Escopo mínimo, rotação (de preferência automática), revogação rápida; segredos de produção separados dos de desenvolvimento e do CI.
- Segredo commitado: revogar e rotacionar primeiro, limpar o histórico depois.

## Webhooks

Fontes: [Webhook Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html) e, como exemplo de fornecedor, a [doc de webhooks da Stripe](https://docs.stripe.com/webhooks) (lida em parte).

- HMAC-SHA256 sobre id, horário e corpo cru; interpretar o JSON só depois de conferir. Comparação em tempo constante.
- Tolerância de horário curta (5 min). Aceitar só a versão de assinatura conhecida e mais de um segredo durante a troca.
- 401 genérico para assinatura ausente ou errada, 400 para corpo malformado, 200 para o repetido já autenticado. 2xx só depois de guardar o evento.
- Guardar o id dos eventos por mais tempo que as retentativas do fornecedor. Não contar com a ordem de chegada: buscar o estado atual.
- Segredo aleatório de 32 bytes ou mais, fora do código. Limite de corpo, só POST, schema estrito.
- Logar id, tipo e resultado; nunca corpo, segredo ou assinatura.

## Gateway de pagamento

Fonte: [Payment Gateway Integration Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Third_Party_Payment_Gateway_Integration_Cheat_Sheet.html). Não trata de Pix nem de reembolso: essas regras são nossas (ARCHITECTURE.md, Pagamentos).

- Conferir valor, moeda e pedido contra o registro próprio, e o estado no servidor do gateway, antes de entregar.
- Aviso atrasado não se descarta: concilia-se.
- Nunca guardar o código de segurança do cartão.

## Lógica de negócio

Fontes: [Business Logic Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html) (a parte final veio resumida) e [Transaction Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html) (voltada a banco com segundo fator; só os princípios valem aqui).

- **Preço**: subtotal, desconto, frete e total nunca vêm do cliente. Ele manda id, quantidade e código de cupom; o servidor calcula o resto do banco.
- **Faixas de negócio**: quantidade ≥ 1 e dentro do limite, sem negativos, sem trocar a moeda no meio.
- **Corridas**: toda checagem seguida de ação (estoque, cupom, limite de itens) é atômica: `UPDATE ... WHERE` condicional conferindo as linhas afetadas, `SELECT ... FOR UPDATE`, `UNIQUE` ou `SERIALIZABLE`. Não supor que a janela é pequena demais.
- **Idempotência**: chave por usuário e operação, presa aos parâmetros (reuso com outro corpo é recusado), autorização antes de devolver o resultado guardado, execução única com concorrência, estado durável. Para a cobrança externa, a chave de idempotência do provedor.
- **Fluxo**: máquina de estados no servidor; estado parcial expira; operação que dá valor (cupom) não se repete.
- **Todas as entradas**: a mesma regra vale em toda porta que chega à operação (rota, webhook, job, script).
- **Transação autorizada**: dados gerados e guardados no servidor; mudança depois da confirmação invalida; conferência final antes de executar (TOCTOU).
