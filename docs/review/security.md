# Segurança

**Alvo: OWASP ASVS 5.0 nível 2** (L1 + L2), escolhido porque o projeto guarda dados pessoais e move dinheiro. O OWASP API Security Top 10 (2023) diz onde as APIs mais falham; o ASVS diz o que verificar. Os IDs entre parênteses (ex.: 2.3.4) são do ASVS 5.0.0. Infraestrutura e deploy: [infra.md](infra.md). Para revisões profundas de segurança existe a skill `security-audit` (modo diff review), que roda antes de commits que tocam auth, pagamentos ou dados pessoais.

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

## Validação de entrada (V2.2, V1)

- [ ] Toda entrada (corpo, query, params, header usado na regra) passa por DTO Zod com allowlist: corpo em `z.strictObject` (campo extra → 400), strings com `max`, números com faixa, arrays com `max`, enums em vez de string livre (2.2.1).
- [ ] Validação **semântica** no service: a quantidade cabe no limite, a variante está ativa, a transição é válida (2.2.3). O DTO só garante o formato.
- [ ] Regras de validação e limites de negócio documentados no `ARCHITECTURE.md` (2.1.1, 2.1.3). Limite novo sem documentação é P3; limite que falta (lista sem teto, quantidade sem máximo) é P2.
- [ ] Nome de coluna ou direção de `orderBy` nunca vem da entrada sem passar por um enum (1.2.4).
- [ ] Nada de merge recursivo de objeto da entrada (prototype pollution); o Fastify já recusa `__proto__` no JSON (há e2e).

## Consumo de recursos (API4, 2.4.1)

- Limites de corpo (global no servidor), de tamanho de string e de array nos DTOs; paginação com `limit` máximo; nada de operação cara (hash de senha, envio de email) sem rate limit.
- Regex sobre entrada de usuário sem backtracking catastrófico (evitar `(a+)+`, quantificadores aninhados).

## Lógica de negócio (API6, V2.3)

- [ ] **Preço, desconto, frete e total são calculados no servidor** a partir do banco; o cliente manda id, quantidade e código de cupom. Aceitar valor do cliente é **P1**.
- [ ] Limites por usuário aplicados no servidor (itens no carrinho, quantidade por item, endereços) e cobertos por teste (2.3.2).
- [ ] Checagem seguida de ação (teto de itens, estoque, uso de cupom) é atômica: `UPDATE ... WHERE` condicional conferindo as linhas, `FOR UPDATE` ou `UNIQUE` (2.3.4). Ler, decidir e gravar sem trava em fluxo concorrente é P1 quando o limite protege dinheiro ou estoque; P2 nos demais. O teste de concorrência precisa de mais pedidos simultâneos do que vagas com folga (o carrinho usa 20 para 10): com poucos, a corrida não aparece e o teste passa mesmo sem a trava.
- [ ] Operação de negócio que grava em mais de um lugar é uma transação (2.3.3).
- [ ] Fluxo em etapas (carrinho → pedido → pagamento) só anda na ordem; a transição é conferida no domínio (2.3.1).
- [ ] Idempotência no checkout e no webhook: chave por usuário e operação, presa ao corpo original, execução única com concorrência.

## SSRF (API7) e integrações (API10)

- URL externa só de lista fixa/config; nunca uma URL vinda do usuário em `fetch`.
- [ ] Webhook: assinatura conferida sobre o corpo cru **antes** de interpretar o JSON, com tolerância de horário e dedup pelo id do evento; payload validado com Zod; 2xx só com o evento gravado. Aceitar sem assinatura é **P1**.
- [ ] Dinheiro só muda de estado pelo que o gateway responde a uma consulta nossa, com valor, moeda e referência conferidos. Confirmar pelo conteúdo do aviso é **P1**.
- [ ] Escrita no gateway leva chave de idempotência estável (derivada do id da cobrança). Chave nova a cada tentativa é **P1**: cobra ou devolve duas vezes.
- [ ] Chamada externa com timeout, sem seguir redirecionamento e com a resposta validada.

## Configuração e HTTP (API8, V4, V13)

- Segredo só pelo env validado, sem default no código, sem valor real no `.env.example`, nunca em log ou resposta (13.3.1).
- Toda resposta sai com `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` e os headers anti-frame, pelo hook de `src/shared/http/http-server.ts` (14.3.2). Rota pública que queira cache (vitrine) define o próprio `Cache-Control` de propósito.
- Corpo com `Content-Type` diferente de JSON (exceto imagem em rota com `IMAGE_UPLOAD`; inclusive formulário e `text/plain`): 415; corpo acima do limite: 413. Os dois têm e2e. O `FastifyAdapter` do Nest registra um parser de formulário por conta própria: por isso a aplicação sobe com `HTTP_APP_OPTIONS` (`bodyParser: false`).
- CORS desligado enquanto não houver front; depois, origens explícitas.
- Docs da API (Swagger) e rotas de operação só expostas de propósito (13.4.5).

## Logs e erros (V16)

- Erro 500 sem stack nem mensagem interna para o cliente (16.5.1); o detalhe fica no log do servidor.
- Falha de dependência de segurança (Redis do rate limit, verificação de assinatura) **falha fechado** (16.5.3).
- Log nunca traz senha, token, header `Authorization`, CPF, telefone ou endereço completo (16.2.5).
- **Pendência registrada**: o projeto ainda não loga eventos de segurança (login com sucesso e falha, 403, tentativa de passar de limite; 16.3.1–16.3.3). Entra com o logger estruturado, antes do primeiro deploy. Até lá, um P2 sobre isso num PR que não trata de logs é fora de escopo.

## Injeção

- SQL só parametrizado (ver prisma-postgres.md). Nada de `eval`, `new Function`, `child_process` com entrada de usuário.
- Nenhum dado de usuário montando caminho de arquivo sem normalizar e restringir à pasta.

## Envio de arquivo (V5)

- Rota de envio exige permissão, e o corpo só é lido **depois** dos guards, com limite contado byte a byte (o `Content-Length` é só um atalho). Ler antes é P1: um anônimo encheria a memória.
- O tipo vem do conteúdo, nunca do `Content-Type` nem do nome. Imagem é refeita pelo `ImageProcessor`; guardar o arquivo recebido como veio é P1.
- Nome e caminho gerados pela API. Limite de pixels e de tempo na conversão.
- Bucket: o público só lê (`s3:GetObject`); listar, gravar e apagar exigem a chave. A leitura pública vale só para `products/*`. Política mais aberta que isso é P1.

## Dados pessoais (LGPD, V14)

- Coletar o mínimo (CPF só quando o pagamento exigir); não logar CPF, telefone, endereço completo, token.
- Dado pessoal fora das respostas de listagem pública e admin que não precisem dele.
- Dado sensível nunca na URL (path ou query), nem em chave de cache do Redis (14.2.1, 14.2.2).

## Dependências

- Dependência nova: conferir manutenção, licença e `npm audit` (alto ou crítico em produção é P1). Overrides justificados no `package.json`.
