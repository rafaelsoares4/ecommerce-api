# Segurança

Referência: OWASP API Security Top 10 (2023), aplicado a este projeto. Para revisões profundas de segurança existe a skill `security-audit` (modo diff review), que roda antes de commits que tocam auth, pagamentos ou dados pessoais.

## Autenticação e autorização

- [ ] **BOLA (API1)**: rota com id de recurso de cliente (pedido, endereço, carrinho) filtra pelo dono vindo do `principal`, nunca do corpo ou da query. Falta é **P1**.
- [ ] **Autenticação (API2)**:
  - Senha com **argon2id**, no mínimo m=19 MiB, t=2, p=1 (OWASP), e parâmetros guardados no hash (formato PHC). bcrypt só em legado (custo ≥ 10, senha ≤ 72 bytes). SHA/MD5 ou senha reversível é P1.
  - Login responde igual para email inexistente e senha errada, e gasta tempo parecido (rodar o hash mesmo sem usuário).
  - Rate limit de login por email e por IP.
  - JWT: algoritmo fixado na verificação (`algorithms: ['HS256']`), `exp` curto, `iss` e `aud` exigidos e conferidos, segredo aleatório do env com ≥ 32 bytes (256 bits). Aceitar `alg` do token ou `none` é P1. Nada sensível no payload (é legível).
  - Refresh token opaco com ≥ 128 bits de CSPRNG, guardado só como **hash** (SHA-256) e comparado em tempo constante, com rotação e detecção de reuso; logout revoga no servidor; troca de senha ou email revoga todos.
  - Comparação de segredos com `timingSafeEqual` sobre digests de mesmo tamanho. Exceção: o refresh token é buscado pelo hash numa coluna única, e quem não sabe o token não controla o hash; a busca no banco não vaza o token.
  - `exp` obrigatório no schema das claims: o jsonwebtoken não recusa token sem `exp` ([sources/auth-libs.md](sources/auth-libs.md)).
  - Rate limit falha **fechado**: Redis fora do ar derruba o login (erro), não libera tentativas sem limite. Os limites têm teste e2e.
- [ ] **Propriedades (API3)**: resposta não traz campo sensível (`passwordHash`, tokens, dados de outro usuário); entrada não aceita campo protegido (`role`, `status`, preço calculado). Ver views e DTOs.
- [ ] **Função (API5)**: rotas `admin/*` com `@RequirePermissions`; nenhuma rota que muda dado fica pública por esquecimento.
- [ ] Desativar usuário ou trocar senha invalida os refresh tokens dele.
- [ ] Criação de admin não tem rota HTTP: só o script `npm run admin:create`. Uma rota que cria usuário com `role` vindo da entrada é P1.
- [ ] Dados pessoais (CPF, telefone, endereço) só aparecem para o próprio cliente e no detalhe do admin; listas e logs não os trazem.

Fontes e detalhes: [sources/security-owasp.md](sources/security-owasp.md).

## Consumo de recursos (API4)

- Limites de corpo, de tamanho de string e de array nos DTOs; paginação com `limit` máximo; nada de operação cara (hash de senha, envio de email) sem rate limit.
- Regex sobre entrada de usuário sem backtracking catastrófico (evitar `(a+)+`, quantificadores aninhados).

## Fluxos de negócio sensíveis (API6)

- Checkout, cupom e estoque com idempotência e conferências no servidor: o preço, o desconto e o total são **recalculados no servidor**, nunca aceitos do cliente (P1).

## SSRF (API7) e integrações (API10)

- URL externa só de lista fixa/config; nunca uma URL vinda do usuário em `fetch`.
- Webhook: assinatura conferida sobre o corpo cru, com tolerância de horário e dedup pelo id do evento; payload validado com Zod.

## Configuração (API8)

- Segredo só pelo env validado, sem default no código, sem valor real no `.env.example`, nunca em log ou resposta.
- Erro 500 sem stack nem mensagem interna para o cliente.
- CORS com origens explícitas quando existir front; `@fastify/helmet` para headers.

## Injeção

- SQL só parametrizado (ver prisma-postgres.md). Nada de `eval`, `new Function`, `child_process` com entrada de usuário.
- Nenhum dado de usuário montando caminho de arquivo sem normalizar e restringir à pasta.

## Dados pessoais (LGPD)

- Coletar o mínimo (CPF só quando o pagamento exigir); não logar CPF, telefone, endereço completo, token.
- Dado pessoal fora das respostas de listagem pública e admin que não precisem dele.

## Dependências

- Dependência nova: conferir manutenção, licença e `npm audit` (alto ou crítico em produção é P1). Overrides justificados no `package.json`.
