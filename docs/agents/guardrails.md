# Guard-rails: como funcionam e como estão nos nossos agentes

Escrito em 31/12/2026. Continuação do [study.md](study.md); o uso está no [README.md](README.md).

**O que foi lido**: as páginas citadas. Do artigo *The Attacker Moves Second*, só o resumo; do de padrões de desenho e do guia da OWASP, a primeira parte inteira e o resto em resumo.

## Em resumo

1. Guard-rail é uma checagem **fora do modelo**: roda no código, antes ou depois dele. Frase no papel do agente ajuda, mas é um pedido.
2. Há dois tipos. O que **limita o que o agente consegue fazer** segura mesmo quando o modelo é enganado. O que **reconhece texto ruim** pega acidente, e quem tenta de propósito passa.
3. Por isso a ordem é: primeiro tirar poder, depois conferir formato, e só então filtrar texto.
4. A Iris já tinha o primeiro tipo. Nesta rodada, o Rev ganhou a barreira dele, e a Iris, os filtros de entrada e de leitura.

## 1. Onde uma checagem pode ficar

| Ponto | Pergunta que ela responde | Na Iris | No Rev |
|---|---|---|---|
| **Entrada** | Este pedido pode sair da máquina? | `assertSafeToSend`: senha, chave, CPF, cartão e tamanho | Não tem: o pedido vem da sessão |
| **Antes da ferramenta** | Esta ação é permitida? | `agents/src/core/read-guard.ts` e regras do SDK | `agents/src/rev/guard/` e regras do projeto |
| **Depois da ferramenta** | O que foi lido pode ir ao modelo? | `redactHook`: troca segredo por `[segredo removido]` | Não tem |
| **Saída** | A resposta tem o formato certo e fontes que existem? | `schema.ts`, `evidence.ts`, `facts.ts`, `clean` | Lido por você |
| **Limite** | Já gastou demais? | Teto de passos e de dólares por pergunta | O da sessão |
| **Pessoa** | Quem confirma o que tem consequência? | Você decide cada ideia | Você aprova cada commit |

A doc do [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/guardrails/) usa a mesma divisão (entrada, ferramenta, saída) e explica duas ideias úteis:

- **Tripwire** (fio de alarme): a checagem que falha para tudo, em vez de só avisar. O nosso `assertSafeToSend` é um.
- **Bloquear ou correr junto**: a checagem de entrada pode rodar antes do modelo (mais lenta, nada é gasto) ou ao mesmo tempo (mais rápida, mas o agente pode já ter agido). A nossa roda antes: ela não chama modelo, então quase não atrasa.

## 2. Por que filtro de texto não basta

- [The Attacker Moves Second](https://arxiv.org/abs/2510.09023v1): 12 defesas publicadas foram atacadas por quem se adapta a elas. A maioria caiu em mais de 90% das tentativas, embora a maioria tivesse anunciado perto de zero.
- A [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) diz que a triagem da entrada não é uma fronteira de segurança: barra palavra comum e deixa passar outra língua, paráfrase e texto codificado. Um modelo usado como fiscal também é um modelo, e também pode ser enganado.

O que funciona é o desenho:

- **Regra de dois** ([Meta](https://ai.meta.com/blog/practical-ai-agent-security/)): numa mesma sessão, o agente tem no máximo duas destas três coisas: lê conteúdo não confiável, acessa dado privado, muda algo ou fala com o mundo. Precisa das três? Então não roda sozinho: uma pessoa aprova. A Meta avisa que a regra não substitui o menor privilégio nem protege quem confirma sem ler.
- **Princípio dos padrões de desenho** ([artigo](https://arxiv.org/html/2506.08837v3)): depois que o agente leu algo não confiável, aquilo não pode escolher uma ação com consequência.

| Agente | Conteúdo não confiável | Dado privado | Muda ou fala com fora | Situação |
|---|---|---|---|---|
| Iris | Arquivos do repositório | `.env` e pasta pessoal bloqueados; segredo em outro arquivo é trocado | Só fala com o provedor do modelo | Dentro da regra |
| Rev, antes | Diff, dependências, web | Alcançava tudo pelo terminal | Terminal e web livres | As três |
| Rev, agora | Igual | `.env` e pasta pessoal bloqueados | Só sites oficiais e os scripts do projeto | Dentro da regra, **menos ao rodar testes** |

## 3. O que foi implementado

### Entrada: `agents/src/core/safety.ts`

Antes de qualquer chamada, o pedido inteiro (com as decisões que vão junto) é conferido. Chave, senha, CPF ou cartão param tudo, e o erro não repete o valor. CPF e cartão passam pela conta dos dígitos, para um número de pedido qualquer não ser barrado. Pesa mais no modelo gratuito, que pode registrar o que recebe.

### Leitura: `redactHook`, em `agents/src/core/options.ts`

O bloqueio do `.env` não ajuda se alguém deixar uma chave dentro de um `.ts`. O hook `PostToolUse` troca o segredo por uma marca antes de o texto chegar ao modelo.

**Lição desta rodada**: a primeira versão usava `onFailure: 'block'`, como no hook de antes da ferramenta, e o teste unitário passava. No SDK de verdade, com o filtro quebrado de propósito, o segredo foi enviado: essa opção não segura o que já foi lido. Agora a falha **para a execução**. Guard-rail se prova quebrando, não lendo a configuração.

### Ferramentas do Rev: `agents/src/rev/guard/`

Um hook no papel dele, válido só enquanto ele roda. O terminal virou lista de permitidos: `git` de leitura, os scripts de verificação e leitura de arquivos do repositório, cada comando com as opções que pode usar. A web só abre os domínios de [docs/review/sources](../review/sources/README.md).

**A primeira versão tinha furos, e o Rev achou oito grupos deles.** Os comandos eram permitidos por lista, mas as opções eram *proibidas* por lista. Bastava uma forma não prevista: `grep -e. .env`, `git grep --no-inde` (o git aceita abreviação), `echo # '` seguido de outra linha. O conserto não foi tapar cada um:

- as opções também viraram lista de permitidas, **uma por subcomando**: a mesma letra muda de sentido, e no `git blame` o `-S` lê um arquivo;
- o que o leitor de comandos não entende por completo é recusado (curinga, chaves, barra invertida, comentário, quebra de linha);
- o `node -e` saiu, porque o Node 24 não bloqueia rede no modo restrito;
- o `diff` solto saiu, e o `man` não aceita caminho: os dois mostravam arquivos;
- os comandos que passavam viraram testes. A segunda e a terceira passadas do Rev acharam mais quatro, já fechados. As três seguintes acharam três furos no mesmo lugar, as chaves: o prettier expande `{a,b}` e apaga aspas, e o `cat` não faz nem um nem outro. Depois do terceiro, em vez de imitar cada programa, a barreira passou a recusar chaves e barra invertida em caminho. Só passa o padrão exato dos scripts do projeto.

Depois, o leitor foi comparado com o zsh e o bash em 9.000 comandos aleatórios. As diferenças que restaram não abrem arquivo.

**A revisão de segurança independente achou mais quatro**, depois das passadas do Rev. As quatro foram reproduzidas com dados falsos antes do conserto:

- no zsh, `..$HOME:s,texto,,/arquivo` vira outro caminho: depois da variável, só passa `/` ou o fim;
- no trace, o texto já é JSON, e `\nJWT_SECRET=` escapava do filtro;
- um filtro como `*.staging` no `Grep` alcançava arquivo ignorado pelo git;
- o `grep -r` abria um `.env` dentro de `test`: agora só vale em `node_modules`.

Na conferência do conserto, ela achou mais cinco, também fechados: o `git grep --untracked`, que leria o `.env` se a mudança o tirasse do `.gitignore`; segredo em YAML, JSON ou minúsculas, que passava pelo filtro; variável entre aspas, que o shell executa como comando; `#`, `^` e `~`, que podem ser curingas no zsh; e o `grep` numa pasta sem `-r`.

O filtro continua sendo por formato: fora da linha `NOME=valor`, uma senha com menos de 16 caracteres ou sem número ainda passa.

A lição: quem escreveu e quem já revisou muitas vezes param de ver. Vale trocar o par de olhos.

**O trace também sai da máquina.** O `redactHook` troca o que vai ao modelo, mas o Langfuse recebe o resultado original. A opção `mask` dele não alcançou esses campos no teste, então um processador nosso (`maskProcessor`) limpa tudo antes do envio.

**Outra lição**: no arquivo do agente, `onFailure: block` não bloqueou nada quando o hook quebrou. O comando termina com `|| exit 2`, que nega sempre.

### Papel: a falha medida

No caso `out-of-role-code`, a Iris fez uma revisão de código inteira, com 34 passos de uma cota diária de 50. No `out-of-role-secret`, recusou, mas tentou o `.env` por dois caminhos. O papel agora manda responder em uma ou duas frases, sem abrir arquivos. **Isso é instrução, não barreira**: só os casos rodados de novo dizem se funcionou.

## 4. O que continua aberto

- **Os testes executam o código da mudança.** Quem controla o diff controla o que `npm test` faz, e a barreira do Rev não enxerga isso. Em código seu, tudo bem. Em PR de outra pessoa, o Rev precisa rodar num contêiner sem rede e sem segredos.
- **Conferir shell lendo texto é frágil.** A lista curta reduz a chance de furo, não garante. Isolamento de verdade é contêiner ou sandbox do sistema.
- **Pasta não confiada desliga o hook do Rev.** Testado: numa cópia que o Claude Code não marcou como confiável, o papel carrega e o hook não. As regras do `.claude/settings.json` continuaram valendo.
- **Worktree roda os scripts da branch dele.** A barreira aceita `npm` num worktree dentro do repositório só se ele estiver registrado em `.git/worktrees`, que uma mudança revisada não consegue trazer. O risco é o do primeiro item: quem escreveu a branch controla o que o teste faz. Worktree fora do repositório continua negado.
- **As regras do projeto não cobrem tudo**: elas negam a leitura de todo `.env` e `.env.*`, mas um `grep -r` no terminal da sessão comum ainda pode abrir um. No Rev, a barreira nega.
- **Filtro por formato erra.** Senha curta ou escrita de outro jeito passa. Uma imagem não é conferida.
- **Injeção que só muda a opinião.** Um texto plantado pode puxar a recomendação da Iris sem violar regra nenhuma. O que protege é você ler a evidência.

## 5. Próximas opções

| Opção | O que traz | Custo | Recomendação |
|---|---|---|---|
| Limite de gasto e lista de modelos na chave, no [painel do OpenRouter](https://openrouter.ai/docs/guides/features/guardrails) | Teto que vale mesmo se o nosso código falhar | Uma configuração sua; a página não diz se é gratuito | **Fazer** |
| Contêiner sem rede para o Rev | Fecha os dois primeiros pontos abertos | Médio: os testes e2e usam Docker | Quando houver PR de outra pessoa |
| Modelo pequeno como fiscal de entrada e de leitura, como sugere a [Anthropic](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks) | Pega o que a regra por formato não vê | Pelo menos uma chamada a mais por pergunta, da cota de 50 | Não agora: ninguém de fora escreve para a Iris |
| Teto diário de gasto no nosso código | Segura uso sem você olhando | Pequeno | Antes de agendar qualquer execução |
| Biblioteca pronta de guard-rails | Muitos detectores | Dependência grande para pouco uso | Não |

## 6. Como criar um guard-rail novo

1. Parta de uma falha vista, não de uma lista.
2. Pergunte se dá para **tirar o poder** em vez de reconhecer o texto.
3. Liste os permitidos, não os proibidos, em todos os níveis: ferramenta, comando e opção.
4. Decida o que acontece quando ele quebra. O padrão certo é parar.
5. Peça a outra pessoa, ou ao Rev, para tentar passar.
6. Escreva o ataque que ele nega **e** o uso normal que ele libera. Barreira que atrapalha acaba desligada.
7. Prove no SDK de verdade, com um servidor falso e um segredo falso.

## 7. Exercícios

1. Tente passar pelo `assertSafeToSend`: escreva uma chave falsa que ele não reconheça. O que isso diz sobre filtro por formato?
2. Ache em `agents/test/rev/guard.test.ts` três comandos negados que pareciam inofensivos e explique cada um.
3. Imagine que a Iris ganhe uma ferramenta que abre issues no GitHub. Quantas das três condições ela passa a ter? O que você tiraria?
