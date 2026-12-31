# Agentes (`agents/`, `.claude/agents/`, `.claude/skills/`)

Fonte: [sources/claude-agent-sdk.md](sources/claude-agent-sdk.md). Desenho e limites: [docs/agents/](../agents/README.md).

- [ ] A Iris continua só lendo: `tools` é lista fechada, `permissionMode` é `dontAsk`, o hook nega o que não conhece e usa `onFailure: 'block'`. Ferramenta nova é decisão do usuário. **P1** se abrir escrita, terminal ou rede.
- [ ] O hook não filtra o resultado de `Grep` e `Glob`: arquivo que ela não pode ver está em `DENIED_READS`, com teste. **P1** se um `.env` puder aparecer numa busca.
- [ ] O gabarito (`agents/evals/`) e as respostas anteriores (`agents/.runs/`) continuam fora do alcance dela.
- [ ] A barreira do Rev (`agents/src/rev/guard/`) continua lista de permitidos. Comando novo entra com um teste do uso liberado e outro do abuso negado. **P1** se der para ler `.env`, gravar arquivo ou mandar dado para fora.
- [ ] O Rev não perde o hook: `PreToolUse` com `matcher: "*"` no frontmatter e `|| exit 2` no comando (lá, `onFailure` não bloqueia).
- [ ] Todo texto que sai da máquina passa por `safety.ts`: o trace por `maskProcessor` (a opção `mask` do Langfuse não alcança os campos da instrumentação), o pedido por `assertSafeToSend`, o que foi lido por `redactHook`. No `PostToolUse`, `onFailure: 'block'` não segura nada: a falha tem de devolver `continue: false`.
- [ ] `allowedTools` não limita nada, só dispensa a pergunta. Quem limita é `tools`.
- [ ] `childEnv` continua lista de permitidos; segredo da API ou do Langfuse não entra.
- [ ] Com `ANTHROPIC_BASE_URL` em outro servidor, nenhuma credencial da Anthropic sai: sem token do provedor, não roda. O `agents/.env` vence o ambiente (`withEnvFile`), porque o app do Claude já define `ANTHROPIC_BASE_URL`. **P1** se sair.
- [ ] `settingSources` só `project`; memória automática e conectores desligados; `claudeMdExcludes` tira todo `CLAUDE.md`. **P1** se o arquivo pessoal voltar a ser enviado: conferir o corpo do pedido com um servidor falso, não só as opções.
- [ ] Texto do modelo só vai ao terminal depois de `clean()`.
- [ ] Todo resultado confere `subtype`, `is_error` e `structured_output`, e passa pelo Zod.
- [ ] Texto que volta ao prompt (decisões) passa por `compileMemory`: uma linha por decisão, sem `<`, e nenhuma decisão some. **P2** se um texto escrito pelo modelo puder abrir ou fechar um bloco do pedido.
- [ ] Comando novo da Iris entra no `Map` de `iris/commands.ts`; ferramenta conferida, no `Map` de `core/read-guard.ts`.
- [ ] Caso de avaliação que muda código roda em `withRepoCopy`, nunca no repositório. Se o trecho plantado mudou, atualizar o caso.
- [ ] Camadas: `iris` e `rev` → `evals` → `core`, e a Iris e o Rev não se importam. Quem cobra é o ESLint: **P2** se a regra for desligada ou contornada.
- [ ] O que muda o comportamento do agente entra na versão dele (`irisVersion`, `revVersion`): sem isso, o placar mistura execuções de papéis diferentes.
- [ ] JSON Schema em draft-07.
- [ ] Nada é enviado ao Langfuse sem as três variáveis; `autoDetectResources` fica `false`, e falha no envio não derruba a resposta.
- [ ] Checagem de avaliação nova tem um exemplo errado que ela reprova.
- [ ] Decisão e nota só pelo comando do usuário; o agente nunca grava.
- [ ] Teste não chama o modelo. Mudança no papel ou numa skill pede rodar casos de avaliação (custa: pedir ao usuário).
- [ ] O SDK não entra no `package.json` da API.
