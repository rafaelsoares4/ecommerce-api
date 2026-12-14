# GitHub Actions e npm CLI: o que a doc oficial diz

Lido em 14/12/2026 nas páginas oficiais abaixo. O CI usa o runner `ubuntu-latest` com o Node do `.nvmrc` (24.22.3, que traz o npm 11.19.1). A doc do npm mostra a 11.21; o comportamento de `allowScripts` foi conferido também no log do nosso CI. Itens marcados *(não confirmado no texto)* vieram de trecho que a leitura não pegou por inteiro: confira na página antes de usar como argumento de P1/P2.

## Sintaxe do workflow

Fonte: [workflow-syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).

- **`permissions`** no topo vale para todos os jobs. Declarada uma permissão, as não citadas ficam `none`; `permissions: {}` tira todas. Em PR de fork o token é só leitura, salvo configuração do admin.
- **`env`**: existe no workflow, no job e no passo; vale o mais específico (passo > job > workflow). Uma variável não pode ser definida a partir de outra do mesmo mapa.
- **`concurrency`**: um run pendente no mesmo grupo é cancelado quando outro entra na fila; com `cancel-in-progress: true`, o run em andamento também. O nome do grupo não diferencia maiúsculas.
- **`timeout-minutes`**: no job, o padrão é 360 minutos; no passo, aceita inteiro positivo até 360 *(não confirmado no texto)*. Por isso todo job e todo passo que pode travar (instalação) leva um limite explícito.
- **`jobs.<id>.name`** é o nome mostrado na interface. Na prática é o nome do check que o ruleset exige: renomear o job quebra a exigência até o ruleset ser atualizado.
- **`on.pull_request`** pode filtrar pela branch base com `branches`/`branches-ignore`. Os tipos de atividade padrão estão em outra página ([events-that-trigger-workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)), não relida.

## Uso seguro

Fonte: [secure-use](https://docs.github.com/en/actions/reference/security/secure-use).

- **Fixar actions pelo SHA completo**, conferindo que o SHA é do repositório da action e não de um fork. Uma tag pode ser movida; um SHA não.
- **`pull_request_target`** roda com token de escrita e segredos mesmo para PR de fork. Combinado com checkout do código do PR, expõe o repositório. Evitar; este projeto usa só `pull_request`.
- **Injeção em `run`**: não interpolar `${{ github.event... }}` (título, corpo, nome de branch) direto no script. Passar por variável de ambiente (`env: TITLE: ${{ ... }}`) e usar `"$TITLE"` no shell.
- **`GITHUB_TOKEN`** com o mínimo: leitura do conteúdo por padrão, ampliando só no job que precisa.

## Ruleset da main

Fonte: [available-rules-for-rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets). O ruleset do projeto está descrito no README.

- **Checks obrigatórios**: podem ter um app como origem esperada (aqui, o GitHub Actions); status de outra origem não libera o merge. Modo estrito = a branch precisa estar atualizada com a base.
- **PR obrigatório**: o PR precisa existir, mas aprovação é opcional (0 a 10). Aprovação vale só de quem tem escrita ou de code owner.
- **Force push e deleção** bloqueados para todos sem permissão de bypass.

## npm CLI

Fontes: [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci), [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit), [package.json](https://docs.npmjs.com/cli/v11/configuring-npm/package-json), [config](https://docs.npmjs.com/cli/v11/using-npm/config), [npm install-scripts](https://docs.npmjs.com/cli/v11/commands/npm-install-scripts), [npm approve-scripts](https://docs.npmjs.com/cli/v11/commands/npm-approve-scripts).

- **`npm ci`** falha se o lockfile não bate com o `package.json`, apaga o `node_modules` antes de instalar e nunca escreve no `package.json` nem no lockfile. `--ignore-scripts` não roda scripts; `--no-audit` e `--no-fund` desligam o relatório de auditoria e a mensagem de financiamento.
- **`npm audit`** sai com código diferente de zero em qualquer vulnerabilidade, a menos que `--audit-level` diga o mínimo. `--omit=dev` tira as dependências de desenvolvimento da conta. `audit fix --force` instala versões major das dependências diretas: nunca rodar sem ler o que muda.
- **`engines`** é só aviso; vira erro com `engine-strict`. Este projeto usa o campo como documentação da versão, junto com o `.nvmrc`.
- **`overrides`** só vale no `package.json` raiz e troca a versão em toda a árvore (ver o `effect` no README).
- **`loglevel`**: o padrão é `notice`; `verbose` mostra `verbose exit <código>` no fim, que o CI usa para saber se o npm terminou.
- **`allowScripts`** (campo do `package.json`, gerido por `npm install-scripts approve|deny|ls|prune`): lista os pacotes cujos scripts de instalação foram revisados. As duas páginas divergem sobre o padrão atual. A de `approve-scripts` diz que é consultivo e que uma versão futura vai bloquear os não revisados; a de `install-scripts` diz que o bloqueio já é o padrão. A doc que vem com o npm instalado (`lib/node_modules/npm/docs/content/commands/npm-approve-scripts.md` e `npm-install-scripts.md`, 11.19.1) tem a mesma divergência. No nosso CI (npm 11.19.1) o comportamento é o consultivo: aviso "not yet covered by allowScripts" e instalação concluída. `strict-allow-scripts` transforma o aviso em erro.
- **Armadilha de versão**: quando o npm passar a bloquear, os scripts de `@prisma/engines`, `prisma` e outros deixam de rodar em silêncio. Antes de subir o Node (e com ele o npm), rodar `npm install-scripts ls` e aprovar o que o projeto precisa.
