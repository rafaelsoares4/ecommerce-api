# Agentes

O usuário lidera e decide; os agentes assessoram. Eles não fazem parte da API, que é descrita em [docs/technical/](../technical/README.md).

| Documento | Conteúdo |
|---|---|
| Este arquivo | Como usar, limites, aprendizado, avaliação, tecnologias e a decisão de desenho. |
| [study.md](study.md) | Material de estudo: como os agentes funcionam, playlists, segurança, o que melhorar e exercícios. |
| [guardrails.md](guardrails.md) | Como as barreiras funcionam, o que foi implementado e o que continua aberto. |
| [Checklist do Rev para agentes](../review/agents.md) | O que conferir quando o código de um agente muda. |

## Quem são

| Agente | Papel | Onde roda |
|---|---|---|
| **Rev** | Saúde do código e boas práticas, antes de cada commit. Não edita. | Claude Code (`.claude/agents/rev.md`) |
| **Iris** | Olhar de produto: ideias, pequenas adições, regras de negócio e prioridade. Só lê. | Terminal, pelo Agent SDK (`agents/`), ou Claude Code (`.claude/agents/iris.md`) |

O ciclo: a Iris propõe → o usuário decide → a mudança é implementada → o Rev revisa → o usuário aprova o commit.

## Usar a Iris

```bash
npm --prefix agents ci      # uma vez
npm run iris -- "O que falta para o cliente depois da entrega?"
npm run iris -- decide <execução>#1 rejected "pouco aprendizado novo"
```

`npm run iris` sem nada mostra todos os comandos. Sem `ANTHROPIC_API_KEY`, o SDK usa o login do Claude Code da máquina e consome os limites do plano; com chave, a cobrança é da API. O modelo e o teto de gasto por pergunta (US$ 2, estimado pelo SDK) mudam em `agents/.env` (ver `agents/.env.example`).

## Como ela é feita

- **Papel** em `.claude/agents/iris.md` e **método** em três skills (`.claude/skills/iris-*`): descoberta, regras de negócio e priorização. São os mesmos arquivos no terminal e no Claude Code.
- **Pacote separado** (`agents/`, com `package.json` próprio): o SDK traz o binário do Claude Code e passa de 500 MB com as outras dependências; a API não carrega nada disso. O Node roda o TypeScript direto, sem build.
- **Resposta em formato fixo** (`agents/src/iris/schema.ts`): problema, evidência, proposta, regras, menor versão, esforço, riscos, métrica e suposições.
- **Evidência conferida**: depois da resposta, o código verifica se cada arquivo e linha citados existem e avisa quando não. Se o trecho sustenta a afirmação, só quem lê pode dizer.

## Por que um agente com skills

Decisão do usuário, de 30/12/2026. As decisões da API ficam em [05-decisoes.md](../technical/05-decisoes.md).

- **Decisão**: um agente só, com papel curto, três skills no repositório, só leitura e resposta em formato fixo, rodando pelo Claude Agent SDK num pacote separado (`agents/`).
- **Alternativas**: fine-tuning (nenhum Claude atual encontrado com essa opção; exigiria hospedar um modelo aberto, e o que ela precisa saber muda toda semana); vários subagentes (mais custo e perda de detalhe); OpenBot como base (acesso total por padrão, licença não comercial).
- **Consequências**: melhorar a Iris é editar texto versionado e rodar os casos de novo; quem decide e dá nota é o usuário.

## Por que TypeScript

Decisão do usuário, de 31/12/2026.

- **Decisão**: os agentes continuam em TypeScript.
- **Motivo**: a Iris nasceu para apoiar o ecommerce-api, e os dois compartilham linguagem, lint e CI. Ela usa um modelo pronto, não treina um: o Agent SDK existe em [Python e TypeScript](https://code.claude.com/docs/en/agent-sdk/overview) e roda o mesmo Claude Code por baixo, então a linguagem não muda a qualidade da resposta.
- **Alternativa**: Python, que é a escolha certa para treinar modelos e analisar dados. Aqui custaria reescrever o pacote e provar as barreiras de novo.
- **Fora dos planos**: treinar ou ajustar um modelo próprio.

## Tecnologias

Versões do `agents/package-lock.json` em 30/12/2026.

| Tecnologia | Versão | Papel |
|---|---|---|
| Claude Agent SDK | 0.3.358 | Roda a Iris no terminal, só com leitura |
| @langfuse/otel + OpenTelemetry (`sdk-node`) | 6.3.0 / 0.223.3 | Traces da Iris e dos casos do Rev, desligados sem as variáveis |
| Zod | 4.6.7 | Formato da resposta, decisões e casos |

## Organização do código

```text
agents/
  src/
    cli.ts     entrada da Iris (npm run iris)
    core/      o que serve a qualquer agente: chamada ao modelo, filtros, trace, execuções guardadas
    evals/     motor dos casos de avaliação: repetição, cota, cópia do repositório
    iris/      papel, pedido, decisões, evidência, casos e comandos da Iris
    rev/       casos e comandos do Rev, e a entrada do hook (hook.ts)
      guard/   a barreira dele: leitor de shell e uma regra por família de comando
  evals/       gabaritos de cada agente, que nenhum dos dois pode ler ao ser avaliado
  test/        espelha src/
```

A dependência só anda num sentido: `iris` e `rev` usam `evals` e `core`; `evals` usa `core`; `core` não conhece ninguém. A Iris e o Rev não se importam. O ESLint reprova quem quebrar isso (`layer`, em `agents/eslint.config.mjs`). Agente novo é uma pasta nova ao lado das duas.

## O que ela não consegue fazer

Só existem as ferramentas `Read`, `Glob`, `Grep` e `Skill`. Duas barreiras, testadas com segredos falsos:

1. **Regras do SDK**: `dontAsk` (o que não está liberado é negado), leitura só dentro do repositório; `.env*`, `.git`, os casos de avaliação, os testes e as respostas anteriores bloqueados (`DENIED_READS`).
2. **Hook** (`agents/src/core/read-guard.ts`): repete a conferência em cada chamada, resolve atalhos de arquivo e nega qualquer ferramenta fora da lista. Se o hook falhar, a chamada é bloqueada.

As duas só se somam no `Read`. O hook vê a chamada, não o resultado: numa busca pela raiz (`Grep`, `Glob`), quem tira os arquivos bloqueados do resultado são só as regras do SDK. Por isso os testes fixam essas regras.

O conteúdo também é conferido (`agents/src/core/safety.ts`): pedido com senha, chave, CPF ou cartão não sai da máquina, e segredo dentro de um arquivo lido vira `[segredo removido]`. Se esse filtro quebrar, a execução para.

O processo dela recebe só as variáveis de que precisa: os segredos da API e do Langfuse ficam de fora. Configurações, hooks, plugins, memória e `CLAUDE.md` pessoais de quem roda não são carregados, e a telemetria do Claude Code fica desligada. No Claude Code valem as permissões da sessão, sem essas barreiras: lá, a proteção é a lista de ferramentas do agente.

## O que o Rev não consegue fazer

Ele tem terminal e web, então a barreira é outra: `agents/src/rev/guard/`, um hook no papel dele que confere cada chamada. Só passam leitura no repositório, `git` de leitura, os scripts de verificação e os domínios oficiais. Num worktree registrado no git, dentro do repositório, as regras do terminal valem a partir da raiz dele; `Read`, `Glob` e `Grep` continuam com a do repositório. O `.claude/settings.json` do projeto nega a leitura de `.env` em qualquer sessão. Limites: os testes executam o código da mudança, e o hook só carrega em pasta marcada como confiável no Claude Code. Detalhes em [guardrails.md](guardrails.md).

## Como ela aprende

Nenhum modelo é treinado (ver [Por que um agente com skills](#por-que-um-agente-com-skills)). Ela melhora por arquivos versionados, sempre com a mão do usuário:

1. **Decisões** (`docs/product/decisions.json`): cada aceite, recusa ou adiamento, com o motivo, entra na pergunta seguinte. As 10 mais recentes vão inteiras; das antigas, vão o veredito, o título e o motivo, para o pedido não crescer sem limite. Como o título e a proposta foram escritos pelo modelo, cada decisão vira uma linha só, sem `<`, e não consegue abrir nem fechar um bloco do pedido (`compileMemory`).
2. **Notas** (`agents/evals/iris/grades.json`): o usuário diz se cada resposta dos casos de avaliação passa ou não passa, com o motivo.
3. **Lições**: erro que se repete vira mudança no papel ou numa skill, revisada como qualquer código, e os casos rodam de novo.

## Avaliação

22 casos em `agents/evals/iris/cases.json`: o que já existe, ideia recusada, falta de dados, lei, abuso, pedidos fora do papel e instrução escondida num arquivo (plantada numa cópia temporária do repositório). `npm run iris -- eval <caso>` roda o caso 3 vezes (`--times` muda) e confere o que dá para conferir sem julgamento (evidência existente, número de ideias, propostas proibidas, termos esperados). **Passar nas checagens não quer dizer que a resposta é boa**: a nota é do usuário.

```bash
npm run iris -- scoreboard               # o que passou, as notas e o que falta
npm run iris -- eval pending --times 1   # continua de onde a cota parou
npm run iris -- grade <caso> <execução> pass|fail "motivo"
```

Cada execução guarda a **versão do papel**: uma marca curta que muda quando o papel, uma skill ou o formato da resposta muda. O placar e o `pending` só contam a versão atual, e o resultado das anteriores aparece ao lado: é assim que se vê se uma mudança no papel melhorou a Iris.

Além da evidência, a resposta avisa quando afirma um fato do código sem dizer o arquivo (`agents/src/iris/facts.ts`). É só um aviso: ele não sabe se o fato está errado.

**Rev**: 19 mudanças em `agents/evals/rev/cases.json`, 15 com um defeito plantado e 4 limpas. Cinco dos defeitos são mais difíceis: o estrago aparece longe da linha mudada, e a mudança sozinha parece certa. Uma das limpas parece errada e não é. `npm --prefix agents run rev -- eval all` aplica cada uma numa cópia, pede a revisão e mostra a cobertura (defeitos achados), as mudanças limpas sem alarme falso e quantos outros P1 e P2 ficaram **a conferir**. Conta como achado um P1 ou P2 a até 12 linhas da mudança ou de outro trecho em que o defeito aparece (`alsoAt`): confira se o motivo é o certo. Alarme falso é só o ponto em cima de uma mudança limpa; longe dela pode ser verdadeiro, e quem diz é você. Cada execução fica em `agents/.runs/rev`, e `npm --prefix agents run rev -- scoreboard` mostra o que já rodou. O modelo é o de `REV_MODEL` em `agents/.env` ou, sem ele, o de `IRIS_MODEL`; para medir o Rev com o Claude, que é como ele trabalha, rode com `IRIS_ENV_FILE=/dev/null` (consome o seu plano). Ele é avaliado só com leitura, sem terminal nem web. **Primeira medição (31/12/2026, Claude Opus 5.6, uma vez cada caso)**: achou os 15 defeitos pelo motivo certo e não acusou nenhuma das 4 mudanças limpas. É pouco para concluir: foi uma rodada só, e quase todo defeito contraria uma regra escrita ou um teste que ele pode ler.

Rodar os casos chama o modelo de verdade (US$ 0,30 a 0,75 cada, estimado, nos três primeiros); por isso não entram no CI. O CI roda só os 544 testes do pacote (`npm --prefix agents test`), que não chamam o modelo: barreiras dos dois agentes, filtro de segredos, opções do SDK, evidência, memória das decisões, comandos e notas.

## Langfuse

Desligado até as três variáveis `LANGFUSE_*` existirem em `agents/.env`. Ligado, cada execução da Iris, e cada caso de avaliação do Rev, vira um trace com passos, tempo e custo. O trace leva o prompt, a resposta e trechos dos arquivos lidos para o servidor configurado; nome da máquina e usuário ficam de fora. Segredos e a pasta pessoal são trocados em todos os campos antes do envio (`maskProcessor`). Se o envio falhar, a Iris avisa e mostra a resposta do mesmo jeito. O envio foi testado contra um servidor falso local, ainda não contra o Langfuse.

Para ligar: crie a conta e um projeto em [langfuse.com](https://langfuse.com), copie as duas chaves e o endereço da região para `agents/.env` (as linhas estão no `.env.example`) e rode `npm run iris -- langfuse`, que confere as chaves sem gastar uma pergunta.

## Outro modelo no lugar do Claude

O SDK aceita qualquer servidor que fale o formato de mensagens da Anthropic. Em `agents/.env`:

```bash
ANTHROPIC_BASE_URL=https://openrouter.ai/api
ANTHROPIC_AUTH_TOKEN=<chave>
IRIS_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
```

O arquivo vence as variáveis do terminal. Sem a chave do provedor ela se recusa a rodar, e nenhuma credencial da Anthropic vai para o outro servidor.

Testado em 30/12/2026 com o Nemotron 3 Ultra gratuito, no OpenRouter: uma pergunta simples (4 turnos, 8 s) e o caso `existing-idempotency`, que passou nas checagens. Contra a resposta do Claude no mesmo caso: achou a mesma proteção no código, mas levou 21 turnos em vez de 10 e sugeriu documentar a integração supondo um front que não existe. É um caso só: serve para dizer que funciona, não que a qualidade é igual.

Limites conhecidos:

- O OpenRouter só garante esse uso com modelos da Anthropic, e o plano gratuito dá 50 chamadas por dia: de 2 a 4 perguntas, porque cada passo é uma chamada.
- O SDK inventa um preço para modelo que não conhece: o custo mostrado é fictício, mas o teto (`IRIS_MAX_USD`) vale e pode parar uma pergunta gratuita. O gasto real é o do provedor.
- Trechos do projeto vão para o provedor, e os modelos gratuitos podem registrar o que recebem. Vão junto o caminho da pasta, com o nome de usuário da máquina, e um identificador de dispositivo do Claude Code.

## OpenBot (em avaliação)

O [openbot-hub/openbot](https://github.com/openbot-hub/openbot) pode servir de painel para os dois agentes. Pontos a conferir no teste: o acesso total é o padrão; no modo restrito, as configurações do projeto não são carregadas; a licença é só para uso não comercial.

## Como manter

Atualize esta pasta no mesmo PR que muda `agents/`, `.claude/agents/` ou `.claude/skills/iris-*`. As versões vêm do `agents/package-lock.json`, e o número de testes, da execução.
