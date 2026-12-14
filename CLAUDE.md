# ecommerce-api

Arquitetura e regras: [ARCHITECTURE.md](ARCHITECTURE.md). Guias de revisão por stack: [docs/review/](docs/review/README.md); resumos das docs oficiais em [docs/review/sources/](docs/review/sources/README.md).

## Antes de cada commit

1. Rodar o **Rev** (agente `rev`, `.claude/agents/rev.md`) sobre as mudanças pendentes.
2. Corrigir os P1. Corrigir os P2 ou justificar por escrito.
3. Mudança que toca auth, tokens, pagamentos ou dados pessoais: também a skill `security-audit` em modo diff review.
4. Commit só com a aprovação explícita do usuário, com o email noreply do GitHub (já configurado por `includeIf` para `~/Local/Estudos/`).
5. **Mensagens de commit em inglês** (assunto e corpo), no formato Conventional Commits: `tipo(escopo): resumo no imperativo`, com escopo opcional (tipos como `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`, `build`, `perf`), assunto com até ~72 caracteres. Código, comentários e documentação seguem em português.

## Base do Rev

Stack nova ou mudança de versão minor/major: atualizar o resumo em `docs/review/sources/` (relendo a doc oficial da versão) e o guia correspondente, no mesmo commit da mudança.

## Ambiente

Docker via Colima. Para o e2e (Testcontainers), se o socket não for encontrado:
`DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock npm run test:e2e`
