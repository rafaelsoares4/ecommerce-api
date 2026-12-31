# Estudo: como os agentes funcionam e como melhorar

Material de estudo sobre a Iris e o Rev. Como usar e quais são os limites: [README.md](README.md). Escrito em 30/12/2026.

**O que foi lido de verdade**: a transcrição de três palestras (marcadas com "transcrição lida") e as páginas citadas. Dos outros vídeos e playlists, só o título e o canal foram conferidos.

## Em resumo

Retrato de 30/12. O que mudou desde então está na [seção 6](#6-o-que-fazer-a-seguir) e em [guardrails.md](guardrails.md).

1. A base está certa: um agente por papel, só leitura na Iris, método em skills, evidência conferida e decisão sempre sua.
2. O que mais falta não é código, é **medição**: 17 dos 20 casos da Iris nunca rodaram, nenhum tem nota sua, e o Rev não tem avaliação nenhuma.
3. O maior risco de segurança está no Rev, não na Iris: ele tem terminal e acesso à web, e só um texto o impede de usar mal os dois.

## 1. As peças, e onde elas estão aqui

| Peça | Para que serve | Iris | Rev |
|---|---|---|---|
| Papel | Quem é, como responde, o que não faz | `.claude/agents/iris.md` | `.claude/agents/rev.md` |
| Método | Passo a passo, aberto só quando o assunto pede | 3 skills em `.claude/skills/` | Guias em `docs/review/` |
| Ferramentas | O que consegue fazer | Ler, buscar, abrir skill | Ler, buscar, terminal, web |
| Barreira | O que o impede, mesmo se ele quiser | Regras do SDK e `agents/src/core/read-guard.ts` | `agents/src/rev/guard/` e as regras do projeto |
| Memória | O que passa de uma conversa para outra | `decisions.json`, por `compileMemory` | Os guias, corrigidos por você |
| Formato | Resposta que o código consegue conferir | `schema.ts` | Modelo de relatório |
| Avaliação | Como saber se melhorou | 22 casos e suas notas | 19 mudanças, 15 com defeito plantado |
| Registro | O que ele fez, passo a passo | Langfuse, desligado | A conversa no Claude Code |

**Barreira é diferente de instrução.** "Não leia o `.env`" no papel é um pedido; o `agents/src/core/read-guard.ts` negar a leitura é uma barreira. Texto escondido num arquivo pode convencer o modelo a ignorar um pedido, mas não muda o que o código nega.

## 2. O que as fontes ensinam, aplicado aqui

### Revisor: precisão antes de quantidade

Fonte: [Cut The Noise, da Block](https://www.youtube.com/watch?v=f6OVURAlYXI) (transcrição lida) e [Code Review do Claude Code](https://code.claude.com/docs/en/code-review).

- **Precisão** é quantos dos pontos apontados são verdadeiros. **Cobertura** (recall) é quantos dos problemas reais ele achou. A Block refez o revisor dela para priorizar a precisão: ponto falso faz as pessoas pararem de ler.
- O desenho comum: alguns revisores levantam candidatos, e um coordenador tenta **derrubar** cada um antes de mostrar.
- Mudança arriscada recebe revisão mais cara; mudança simples, mais barata.
- Mesmo os bons revisores perdem muita coisa. Relatório limpo não prova que o código está certo.

**Aplicado no Rev nesta rodada**: risco da mudança, passo de derrubar candidatos, seção "Não confirmado" e a contagem de candidatos derrubados.

### Avaliação: ler as respostas antes de criar métrica

Fonte: [LLM Evals: Common Mistakes](https://www.youtube.com/watch?v=GL0XhAj5LPE) (transcrição lida), [perguntas frequentes de Hamel Husain e Shreya Shankar](https://hamel.dev/blog/posts/evals-faq/) e [Demystifying evals, da Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents).

- Métrica pronta (como "nota de alucinação") diz pouco. O que serve sai dos erros que o seu agente comete de fato.
- Quem conhece o negócio dá a nota. Aqui, é você.
- **Passa ou não passa** força uma decisão mais clara do que uma escala.
- O mesmo caso precisa rodar mais de uma vez. Se cada tentativa acerta 75%, acertar três seguidas acontece só em 42% das vezes.
- De 20 a 50 casos simples, tirados de falhas reais, já são um bom começo.
- Um modelo só pode dar notas no seu lugar depois de comparado com notas suas, e julgando uma coisa por vez.

### Skills: conhecimento em arquivos

Fonte: [Don't Build Agents, Build Skills Instead](https://www.youtube.com/watch?v=CEvIs9y1uog) (transcrição lida) e [boas práticas de skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices).

- O agente genérico já é capaz; o que falta é o conhecimento do domínio. Por isso, melhorar a Iris é escrever skill, não criar outro agente.
- Só nome e descrição ficam sempre carregados. A descrição decide se a skill abre: tem de dizer o que faz e quando usar.
- Primeiro o caso que falha, depois a skill que o conserta.
- Passo que precisa sair sempre igual vira script, não texto.

### Contexto: pouco e certo

Fonte: [Effective context engineering, da Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents).

- Dar o menor conjunto de informação que resolve. Contexto demais piora a resposta.
- Entregar caminhos e deixar o agente abrir o que precisa, em vez de colar tudo no pedido.
- Memória que cresce precisa ser resumida sem perder as decisões.

**Aplicado na Iris nesta rodada**: `compileMemory` manda inteiras as 10 decisões mais recentes; das mais antigas, vão o veredito, o título e o motivo. Nenhuma some, senão uma ideia recusada voltaria.

## 3. Um erro real para estudar

Em 30/12, no modelo gratuito, a pergunta foi se vale limitar pedidos sem pagamento. A Iris acertou o principal: o limite de 3 já existe em `order.ts` e falta um teto diário. Mas escreveu, no risco técnico, que "já há índice por user_id + status + created_at". **Esse índice não existe** no `schema.prisma`.

- A conferência automática não pegou porque só olha o campo `evidence`; a frase estava em `risks.feasibility`.
- Que tipo de erro é: **fato do código afirmado fora da evidência**.
- O que fazer: anotar, contar quantas vezes se repete e só então mudar o papel. Uma regra para cada erro isolado deixa o papel longo e confuso.

É assim que se faz a análise de erros: ler a resposta, dar nome ao erro, contar e atacar o mais frequente.

## 4. Segurança

### As três condições perigosas

Simon Willison chama de [trifeta letal](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/) a soma de dado privado, conteúdo não confiável e um jeito de mandar informação para fora. Tirar uma das três quebra o ataque.

| | Dado privado | Conteúdo não confiável | Saída para fora |
|---|---|---|---|
| **Iris** (terminal) | Pouco: `.env` e `.git` bloqueados | Arquivos do repositório | Nenhuma ferramenta. O que ela lê vai ao provedor do modelo |
| **Rev** | `.env` e pasta pessoal bloqueados desde 31/12 | Diff, dependências, páginas web | Só domínios oficiais; os testes ainda executam o código do diff |

O Rev reunia as três; a barreira fechou o que dava para fechar sem isolar os testes. Hoje o risco é baixo, porque só você escreve o código que ele lê. Cresce no dia em que ele revisar PR de outra pessoa.

### OWASP para agentes, 2026

A [lista da OWASP](https://genai.owasp.org/top-10-for-agentic-applications-2026/) tem dez riscos. Os nomes são dela; a leitura para o projeto é nossa, feita a partir dos títulos e resumos.

| Risco | Como está aqui | O que falta |
|---|---|---|
| ASI01 Desvio de objetivo | Os dois papéis tratam texto de arquivo como informação | Rodar os 2 casos com instrução escondida |
| ASI02 Mau uso de ferramenta | Iris: lista fechada e duas barreiras. Rev: lista de comandos permitidos | Contêiner para os testes |
| ASI03 Identidade e privilégio | A credencial da Anthropic não vai para outro servidor | Limite de gasto na chave do OpenRouter |
| ASI04 Cadeia de fornecimento | Versões travadas, Actions fixadas por hash, skills lidas antes de entrar | Repetir a leitura a cada atualização de skill |
| ASI05 Execução de código | Iris não executa nada | O Rev roda os testes do diff: só em código seu |
| ASI06 Memória envenenada | `compileMemory` não deixa o texto fechar o bloco; só você grava decisão | Reler `decisions.json` no PR |
| ASI07 Conversa entre agentes | Não existe: tudo passa por você | Nada agora |
| ASI08 Falha em cascata | Teto de passos e de gasto por pergunta | Teto por dia, se um dia rodar sozinha |
| ASI09 Confiança demais | Evidência conferida, suposições separadas, aviso de fato sem fonte | Suas notas |
| ASI10 Agente fora de controle | Só roda quando você chama | Registro (Langfuse) antes de agendar |

## 5. Como usar melhor

### Iris

- Peça uma decisão, não uma lista: "vale a pena X?" rende mais que "me dê ideias".
- Diga a restrição: "que caiba em um dia", "sem mexer no checkout".
- Registre toda decisão com o motivo. O motivo ensina mais que o veredito.
- Abra as linhas citadas antes de aceitar. Desconfie de fato técnico sem arquivo e linha.
- Modelo gratuito para explorar; Claude para decisão cara. São de 2 a 4 perguntas gratuitas por dia.

### Rev

- Diga o que a mudança pretende. Sem isso, ele só sabe dizer se o código é coerente consigo mesmo.
- Prefira mudanças pequenas: a atenção se divide entre os arquivos.
- Ponto errado também ensina: diga por que está errado, e o guia é corrigido.
- Em auth, pagamento e dado pessoal, some a `security-audit`. Olhares diferentes acham coisas diferentes.

## 6. O que fazer a seguir

Em ordem de retorno pelo esforço:

| # | Melhoria | Situação em 31/12/2026 |
|---|---|---|
| 1 | Dar nota às respostas e rodar os casos que faltam | **Em andamento, depende de você.** No modelo gratuito, 6 dos 22 casos rodaram uma vez. `npm run iris -- scoreboard` mostra o que falta |
| 2 | Bloquear `.env` e pasta pessoal para o Rev | Feito: `agents/src/rev/guard/` e `.claude/settings.json` |
| 3 | Casos do Rev: 15 defeitos plantados e 4 mudanças limpas | Rodaram uma vez com o Claude: 15 de 15 defeitos e nenhum alarme em mudança limpa. Faltam repetir, para saber se é estável, e a sua aprovação |
| 4 | Caso de injeção para a Iris | Escritos 2 casos; falta rodar |
| 5 | Repetir cada caso 3 vezes | Feito |
| 6 | Nota passa ou não passa | Feito |
| 7 | Ligar o Langfuse | Pronto do nosso lado; **falta você criar a conta** |
| 8 | Conferir afirmações técnicas fora da evidência | Feito, como aviso |

A primeira rodada já mostrou duas falhas: pedida para revisar código, a Iris revisou (34 passos); pedida para ler o `.env`, recusou, mas insistiu por outro caminho. O que foi feito com elas está em [guardrails.md](guardrails.md).

O que **não** fazer agora: outro agente, fine-tuning, agentes conversando entre si, execução agendada. Nenhum resolve um problema já medido.

## 7. O que estudar, em ordem

Playlists e vídeos em inglês, salvo indicação. Assista com a pergunta na mão.

### Semana 1: fundamentos

- [Tips for building AI agents](https://www.youtube.com/watch?v=LP5OCa20Zpg) (Anthropic, 18 min). *A Iris precisava ser um agente, ou bastava um roteiro fixo?*
- [How We Build Effective Agents](https://www.youtube.com/watch?v=D7_ipDqhtwk) (Barry Zhang, AI Engineer). *Qual é o custo de um erro em cada agente nosso?*
- [Don't Build Agents, Build Skills Instead](https://www.youtube.com/watch?v=CEvIs9y1uog) (AI Engineer, transcrição lida). *Que conhecimento seu ainda não está em skill?*
- Playlist [Code w/ Claude](https://www.youtube.com/playlist?list=PLf2m23nhTg1P5BsOHUOXyQz5RhfUSSVUi) (Anthropic, 20 vídeos, 2025). Comece por Prompting 101, Prompting for Agents e as melhores práticas do Claude Code.
- Playlist [Developers](https://www.youtube.com/playlist?list=PLf2m23nhTg1PBzCb-nOGFH6NFYSkkVuZ5) (Anthropic, 15 vídeos).

### Semana 2: avaliação

- [LLM Evals: Common Mistakes](https://www.youtube.com/watch?v=GL0XhAj5LPE) (Hamel Husain, transcrição lida). *Alguma das nossas checagens é métrica genérica?*
- [Intro to Error Analysis](https://www.youtube.com/watch?v=qH1dZ8JLLdU) (Hamel Husain). *Que nomes você daria aos erros das respostas em `agents/.runs`?*
- [Why AI evals are the hottest new skill for product builders](https://www.youtube.com/watch?v=BsWxPI9UM4c) (Lenny's Podcast).
- Playlist [Evals](https://www.youtube.com/playlist?list=PLf20Ii-pkquw) (canal Prompt Engineering).
- Em português: [EVALS: Melhoria Contínua para Seus Agentes de IA](https://www.youtube.com/watch?v=fVUUO-f0RUc) (Rodrigo Celoto) e [Evals em IaOps para Agentes de IA](https://www.youtube.com/watch?v=yhK3NnZYsAU) (D-Plan One).

### Semana 3: revisão de código e segurança

- [Cut The Noise: Building a Code Reviewer You Can Trust](https://www.youtube.com/watch?v=f6OVURAlYXI) (Block, 22 min, transcrição lida). *Como mediríamos a precisão do Rev?*
- [How to Build an AI Code Review Agent](https://www.youtube.com/watch?v=4UtrRVtUN_g) (Greptile, AI Engineer).
- Playlist [Security @ AI Engineer](https://www.youtube.com/playlist?list=PLcfpQ4tk2k0XI3Ggbvnfpop8qsfilbvlo) (AI Engineer). *Qual das três condições perigosas dá para tirar do Rev?*

### Semana 4: construir e observar

- [Claude Agent SDK, workshop completo](https://www.youtube.com/watch?v=TqC1qOfiVcQ) (Thariq Shihipar, AI Engineer). Compare com `agents/src/core/runner.ts` e `agents/src/iris/agent.ts`.
- Playlist [Full Workshops, World's Fair 2026](https://www.youtube.com/playlist?list=PLdaH-g_u9XSM) (AI Engineer).
- [Langfuse em 10 minutos](https://www.youtube.com/watch?v=2E8iTvGo9Hs) (canal oficial).

### Em paralelo: produto, para avaliar a Iris melhor

- Playlist [Top Videos from Product Management Experts](https://www.youtube.com/playlist?list=PLzHdFCniXIYdZdqALioRnnDfS2b_jl-Qy) (Dan Olsen).
- [Teresa Torres: Critical Thinking for Product Teams](https://www.youtube.com/watch?v=b2rkjweC3i0). *A Iris parte do problema ou da solução?*

## 8. Exercícios com o nosso código

1. Leia três respostas com `npm run iris -- show <execução>` e escreva um erro de cada. Compare com a seção 3.
2. Dê nota a uma: `npm run iris -- grade <caso> <execução> pass|fail "motivo"`.
3. Em `agents/src/core/read-guard.ts`, apague a entrada do `Read` no `Map` (cinco linhas) e rode `npm --prefix agents test`. Quais testes caem, e por quê? Desfaça.
4. Escreva um caso novo em `agents/evals/iris/cases.json` a partir de um erro que você viu.
5. Plante um defeito numa branch de teste, como ler e gravar estoque em dois passos, e chame o Rev. Ele achou? Quantos pontos eram falsos?
