# CI e ferramentas

Vale para `.github/workflows/`, `package.json` (scripts, `engines`, `overrides`, `allowScripts`), `.nvmrc` e o ruleset da `main`. Fontes: [sources/github-actions-npm.md](sources/github-actions-npm.md).

- [ ] Actions fixadas pelo SHA completo, com a tag no comentário. Tag solta (`@v7`) é P2.
- [ ] `permissions` no topo do workflow com o mínimo (`contents: read`). Gatilho `pull_request_target` com checkout do código do PR é P1.
- [ ] Nenhum `${{ github.event... }}` interpolado direto num `run`: passar por `env`. Interpolação de campo que o autor do PR controla (título, branch) é P1.
- [ ] Todo job tem `timeout-minutes`, e a instalação tem limite no passo. Sem limite, um travamento consome até 6 horas do runner.
- [ ] Renomear um job (`name:`) exige atualizar o ruleset da `main` no mesmo PR, ou o check obrigatório nunca aparece e o merge trava.
- [ ] A versão do Node vem do `.nvmrc`, exata; o CI e a máquina local usam a mesma. Mudar a versão: rodar a suíte inteira com a nova e conferir `npm install-scripts ls`.
- [ ] Script de teste que muda a forma de rodar o Jest (flags do Node, `--runInBand`) é a única forma de rodar aquela suíte: checagens à mão (mutação, depuração) usam o `npm run`, não `npx jest` direto.
- [ ] O `test:e2e` roda com `--throw-deprecation`. Tirar a flag para silenciar um aviso é P2: o aviso vira erro na próxima major da dependência.
- [ ] `npm audit --omit=dev` sem vulnerabilidade alta antes do commit; `audit fix --force` nunca sem ler o que muda.
