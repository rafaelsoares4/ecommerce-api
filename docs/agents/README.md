# Agentes

O usuário lidera e decide; os agentes assessoram. Eles não fazem parte da API, que é descrita em [docs/technical/](../technical/README.md).

| Documento | Conteúdo |
|---|---|
| Este arquivo | Como usar, limites, aprendizado, avaliação, tecnologias e a decisão de desenho. |
| [estudo.md](estudo.md) | Material de estudo: como os agentes funcionam, playlists, segurança, o que melhorar e exercícios. |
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
npm run iris -- decidir <execução>#1 recusada "pouco aprendizado novo"
```

`npm run iris` sem nada mostra todos os comandos. Sem `ANTHROPIC_API_KEY`, o SDK usa o login do Claude Code da máquina e consome os limites do plano; com chave, a cobrança é da API. O modelo e o teto de gasto por pergunta (US$ 2, estimado pelo SDK) mudam em `agents/.env` (ver `agents/.env.example`).

## Como ela é feita

- **Papel** em `.claude/agents/iris.md` e **método** em três skills (`.claude/skills/iris-*`): descoberta, regras de negócio e priorização. São os mesmos arquivos no terminal e no Claude Code.
- **Pacote separado** (`agents/`, com `package.json` próprio): o SDK traz o binário do Claude Code e passa de 500 MB com as outras dependências; a API não carrega nada disso. O Node roda o TypeScript direto, sem build.
- **Resposta em formato fixo** (`agents/src/schema.ts`): problema, evidência, proposta, regras, menor versão, esforço, riscos, métrica e suposições.
- **Evidência conferida**: depois da resposta, o código verifica se cada arquivo e linha citados existem e avisa quando não. Se o trecho sustenta a afirmação, só quem lê pode dizer.

## Por que um agente com skills

Decisão do usuário, de 30/12/2026. As decisões da API ficam em [05-decisoes.md](../technical/05-decisoes.md).

- **Decisão**: um agente só, com papel curto, três skills no repositório, só leitura e resposta em formato fixo, rodando pelo Claude Agent SDK num pacote separado (`agents/`).
- **Alternativas**: fine-tuning (nenhum Claude atual encontrado com essa opção; exigiria hospedar um modelo aberto, e o que ela precisa saber muda toda semana); vários subagentes (mais custo e perda de detalhe); OpenBot como base (acesso total por padrão, licença não comercial).
- **Consequências**: melhorar a Iris é editar texto versionado e rodar os casos de novo; quem decide e dá nota é o usuário.

## Tecnologias

Versões do `agents/package-lock.json` em 30/12/2026.

| Tecnologia | Versão | Papel |
|---|---|---|
| Claude Agent SDK | 0.3.358 | Roda a Iris no terminal, só com leitura |
| @langfuse/otel + OpenTelemetry (`sdk-node`) | 6.3.0 / 0.223.3 | Traces da Iris, desligados sem as variáveis |
| Zod | 4.6.7 | Formato da resposta, decisões e casos |

## O que ela não consegue fazer

Só existem as ferramentas `Read`, `Glob`, `Grep` e `Skill`. Duas barreiras, testadas com segredos falsos:

1. **Regras do SDK**: `dontAsk` (o que não está liberado é negado), leitura só dentro do repositório; `.env*`, `.git`, os casos de avaliação, os testes e as respostas anteriores bloqueados (`DENIED_READS`).
2. **Hook** (`agents/src/guard.ts`): repete a conferência em cada chamada, resolve atalhos de arquivo e nega qualquer ferramenta fora da lista. Se o hook falhar, a chamada é bloqueada.

As duas só se somam no `Read`. O hook vê a chamada, não o resultado: numa busca pela raiz (`Grep`, `Glob`), quem tira os arquivos bloqueados do resultado são só as regras do SDK. Por isso os testes fixam essas regras.

O processo dela recebe só as variáveis de que precisa: os segredos da API e do Langfuse ficam de fora. Configurações, hooks, plugins, memória e `CLAUDE.md` pessoais de quem roda não são carregados, e a telemetria do Claude Code fica desligada. No Claude Code valem as permissões da sessão, sem essas barreiras: lá, a proteção é a lista de ferramentas do agente.

## Como ela aprende

Nenhum modelo é treinado (ver [Por que um agente com skills](#por-que-um-agente-com-skills)). Ela melhora por arquivos versionados, sempre com a mão do usuário:

1. **Decisões** (`docs/product/decisions.json`): cada aceite, recusa ou adiamento, com o motivo, entra na pergunta seguinte. As 10 mais recentes vão inteiras; das antigas, vão o veredito, o título e o motivo, para o pedido não crescer sem limite. Como o título e a proposta foram escritos pelo modelo, cada decisão vira uma linha só, sem `<`, e não consegue abrir nem fechar um bloco do pedido (`compileMemory`).
2. **Notas** (`agents/evals/grades.json`): o usuário dá de 0 a 2 às respostas dos casos de avaliação.
3. **Lições**: erro que se repete vira mudança no papel ou numa skill, revisada como qualquer código, e os casos rodam de novo.

## Avaliação

20 casos em `agents/evals/cases.json`: o que já existe, ideia recusada, falta de dados, lei, abuso, pedidos fora do papel. `npm run iris -- avaliar <caso>` roda um caso e confere o que dá para conferir sem julgamento (evidência existente, número de ideias, propostas proibidas, termos esperados). **Passar nas checagens não quer dizer que a resposta é boa**: a nota é do usuário.

Rodar os casos chama o modelo de verdade (US$ 0,30 a 0,75 cada, estimado, nos três primeiros); por isso não entram no CI. O CI roda só os 68 testes do pacote (`npm --prefix agents test`), que não chamam o modelo: barreira de leitura, opções do SDK, evidência, memória das decisões, comandos e notas.

## Langfuse

Desligado até as três variáveis `LANGFUSE_*` existirem em `agents/.env`. Ligado, cada execução vira um trace com passos, tempo e custo. O trace leva o prompt, a resposta e trechos dos arquivos lidos para o servidor configurado; nome da máquina e usuário ficam de fora. Se o envio falhar, a Iris avisa e mostra a resposta do mesmo jeito. O envio foi testado contra um servidor falso local, ainda não contra o Langfuse.

## Outro modelo no lugar do Claude

O SDK aceita qualquer servidor que fale o formato de mensagens da Anthropic. Em `agents/.env`:

```bash
ANTHROPIC_BASE_URL=https://openrouter.ai/api
ANTHROPIC_AUTH_TOKEN=<chave>
IRIS_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
```

O arquivo vence as variáveis do terminal. Sem a chave do provedor ela se recusa a rodar, e nenhuma credencial da Anthropic vai para o outro servidor.

Testado em 30/12/2026 com o Nemotron 3 Ultra gratuito, no OpenRouter: uma pergunta simples (4 turnos, 8 s) e o caso `ja-existe-idempotencia`, que passou nas checagens. Contra a resposta do Claude no mesmo caso: achou a mesma proteção no código, mas levou 21 turnos em vez de 10 e sugeriu documentar a integração supondo um front que não existe. É um caso só: serve para dizer que funciona, não que a qualidade é igual.

Limites conhecidos:

- O OpenRouter só garante esse uso com modelos da Anthropic, e o plano gratuito dá 50 chamadas por dia: de 2 a 4 perguntas, porque cada passo é uma chamada.
- O SDK inventa um preço para modelo que não conhece: o custo mostrado é fictício, mas o teto (`IRIS_MAX_USD`) vale e pode parar uma pergunta gratuita. O gasto real é o do provedor.
- Trechos do projeto vão para o provedor, e os modelos gratuitos podem registrar o que recebem. Vão junto o caminho da pasta, com o nome de usuário da máquina, e um identificador de dispositivo do Claude Code.

## OpenBot (em avaliação)

O [openbot-hub/openbot](https://github.com/openbot-hub/openbot) pode servir de painel para os dois agentes. Pontos a conferir no teste: o acesso total é o padrão; no modo restrito, as configurações do projeto não são carregadas; a licença é só para uso não comercial.

## Como manter

Atualize esta pasta no mesmo PR que muda `agents/`, `.claude/agents/` ou `.claude/skills/iris-*`. As versões vêm do `agents/package-lock.json`, e o número de testes, da execução.
