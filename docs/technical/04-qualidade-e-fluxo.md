# Qualidade e fluxo de trabalho

## Testes

| Camada | Onde | Como roda | Hoje |
|---|---|---|---|
| Unitários | `src/**/*.spec.ts` | `npm test` (Jest, sem banco) | 224 testes: regras puras (catálogo, fotos, carrinho, estoque, frete, pedido, cobrança, assinatura do webhook, CPF, slug, Money), casos de uso das reservas, transação compartilhada, tokens, guards, env, conversão das fotos |
| E2E | `test/*.e2e-spec.ts` | `npm run test:e2e` (Testcontainers sobe Postgres 17 e Redis 8 por suíte) | 199 testes em 15 suítes: health, auth, auth com Redis fora do ar, IP do cliente atrás de proxy, customers, catalog, fotos (com um servidor S3 real), cart, inventory, checkout, orders, payments (com o gateway simulado por HTTP), jobs, servidor HTTP, produtos de exemplo |

Regras do projeto:

- Feature entra com teste; bug em fluxo importante entra com teste que reproduz a falha.
- **O teste precisa falhar quando o código está errado.** Os controles importantes foram conferidos por mutação (tirar o controle e ver o teste falhar): limites de rate limit, falha fechada do Redis, `@IgnoreAccessToken`, `findOptions` na transação, `bodyParser: false`, trava do carrinho, trava do saldo ao reservar, condição do UPDATE de baixa, trava do carrinho ao tirar item (sem ela, deadlock e 500), teto da reserva (também tirando e pondo o item), limite de taxa do carrinho, trava do carrinho no checkout, trava do pedido, ordem das travas de saldo, conferência do total, prazo do pagamento, dono do pedido, teto de pedidos pendentes, status da conta e revogação da família no refresh, segunda conferência da `Idempotency-Key`, `orders:write` nas rotas de envio, entrega e cancelamento, e status `PENDING` no vencimento. Em pagamentos: trava da cobrança, conferência da transição, aviso que chega durante a consulta, chave de idempotência no gateway, devolução do pagamento recusado e marca de reembolso no pedido. Em fotos: imagem fora da rota de envio, contagem de bytes, fechamento da conexão, 401 legível no meio do envio, pasta pública, segunda conferência do máximo, arquivo do envio recusado, arquivo da foto apagada, permissões, ordem e foto da cor que saiu de linha.
- **Teste de concorrência** precisa de mais pedidos simultâneos do que vagas, com folga: com 6 pedidos para 1 vaga a corrida não aparecia e o teste passava sem a trava; com 20 para 10, falha nas três rodadas sem ela. Quando nem isso basta, o teste segura uma trava anterior (as linhas dos carrinhos) e solta todos os pedidos de uma vez: o de reservas do estoque pegava a corrida 1 vez em 3 e passou a pegar 3 em 3.
- **Regra no banco** (CHECK, índice parcial) tem e2e que tenta violá-la direto pelo Prisma.
- `--throw-deprecation` no e2e: um aviso de depreciação vira falha (pegou o uso concorrente do cliente pg dentro de transação).
- `test/support/test-app.ts` sobe a aplicação com o mesmo adaptador e as mesmas opções HTTP do `main.ts`, cria um admin e devolve o token dele, e oferece `resetRateLimits()` e `stopRedis()`.

## CI

`.github/workflows/ci.yml`, em todo PR e push na main, com Node do `.nvmrc`:

| Job | Passos | Timeout |
|---|---|---|
| Typecheck, lint, formatação e unitários | `npm ci` (4 min), `typecheck`, `lint`, `prettier --check`, `npm test` | 10 min |
| e2e (Postgres e Redis reais via Testcontainers) | `npm ci` (4 min), `npm run test:e2e` | 15 min |
| Agentes | em `agents/`: `npm ci` (4 min), `typecheck`, `lint`, `format:check`, `npm test`; não chama o modelo | 10 min |

- Actions fixadas por SHA.
- O `npm ci` tem timeout próprio de 4 min por causa de um travamento intermitente do npm 11.19 no runner (14/12, sem causa no log; `--loglevel=verbose` ligado para investigar uma recaída).

## Ruleset da main

Ruleset do GitHub (id 29444935), sem bypass: proibido apagar a branch e fazer force push; PR obrigatório (0 aprovações, conversas resolvidas); os jobs de verificações e de e2e obrigatórios (o dos agentes não), com a branch atualizada com a main. Renomear um job exige atualizar o ruleset.

## Segurança

Alvo: **OWASP ASVS 5.0 nível 2**. Detalhes em [docs/review/security.md](../review/security.md) e [docs/review/infra.md](../review/infra.md).

Já feito:

| Área | O quê |
|---|---|
| Autenticação | argon2id, JWT com algoritmo e claims fixos, refresh token opaco com rotação e detecção de reuso, rate limit falhando fechado |
| Autorização | Guards globais, RBAC por permissões, dono sempre do token, recurso alheio = 404 |
| Validação | DTO Zod em toda entrada, `strictObject` nos corpos de auth, customers e carrinho (o catálogo ainda usa `z.object`, que descarta campo extra), limites de tamanho, regras semânticas no service |
| Lógica de negócio | Preço e total no servidor, limites por cliente com trava de linha, regras repetidas no banco |
| Pagamentos | Valor do pedido gravado, webhook com HMAC sobre o corpo cru e tolerância de 5 min, estado sempre conferido no gateway, chaves de idempotência |
| Fotos | Leitura depois dos guards, 10 MB, 40 megapixels, só JPEG/PNG/WebP pelo conteúdo, arquivo refeito em WebP, bucket sem listagem |
| HTTP | 64 KiB, só JSON (imagem só na rota de envio), headers de segurança, `no-store`, `requestTimeout` |
| Banco | Timeouts de statement e de transação ociosa; SQL cru só com template parametrizado |
| Dependências | `npm audit --omit=dev`: em 30/12, 1 alerta alto em `mysql2`, que só vem junto do CLI do `prisma` e não é carregado (o banco é Postgres); a correção sugerida é ir ao Prisma 8 |

Pendente antes do primeiro deploy: log estruturado com eventos de segurança (ASVS 16.3), roles separadas no Postgres, ACL e TLS no Redis, Dockerfile endurecido, limpeza de `refresh_tokens` expirados (job a criar), `TRUSTED_PROXIES` com o endereço do proxy e agrupamento IPv6 /64 nos limites por IP. Também a limpeza de `payment_events` antigos e a imagem de produção sem o `gateway-simulator`.

## Fluxo de trabalho

```mermaid
flowchart LR
  A[branch feat/*] --> B[código + testes]
  B --> C[verificações locais]
  C --> D[Rev]
  D -->|P1/P2| B
  D --> E[security-audit<br/>se toca auth, tokens,<br/>pagamentos, dados pessoais]
  E --> F[aprovação do usuário]
  F --> G[commit em inglês<br/>Conventional Commits]
  G --> H[push + PR]
  H --> I[CI verde + ruleset]
  I --> J[merge pelo usuário]
```

- **Branches**: `chore/*`, `feat/*`; nunca direto na main (o ruleset impede).
- **Rev** (`.claude/agents/rev.md`): revisor de código que roda antes de cada commit. Lê o ARCHITECTURE.md e os guias de `docs/review/`, roda typecheck, lint, prettier, unitários e e2e, tenta derrubar cada ponto antes de relatar e devolve P1/P2/P3 com risco e veredito. P1 bloqueia; P2 é corrigido ou justificado por escrito. Não edita código.
- **security-audit** (skill, modo diff review): revisão de segurança da mudança quando ela toca auth, tokens, pagamentos ou dados pessoais.
- **Base do Rev**: stack nova ou troca de versão minor/major atualiza o resumo em `docs/review/sources/` e o guia correspondente no mesmo commit.
- **Commits**: em inglês, `tipo(escopo): resumo`, com o email noreply do GitHub (por `includeIf` em `~/Local/Estudos/`); só com aprovação explícita do usuário. Código, comentários e documentação em português.

Os agentes (Rev e Iris) têm documentação própria em [docs/agents/](../agents/README.md).
