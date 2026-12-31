# Agentes (`agents/`, `.claude/agents/`, `.claude/skills/`)

Fonte: [sources/claude-agent-sdk.md](sources/claude-agent-sdk.md). Desenho e limites: [06-agentes.md](../technical/06-agentes.md).

- [ ] A Iris continua só lendo: `tools` é lista fechada, `permissionMode` é `dontAsk`, o hook nega o que não conhece e usa `onFailure: 'block'`. Ferramenta nova é decisão do usuário. **P1** se abrir escrita, terminal ou rede.
- [ ] O hook não filtra o resultado de `Grep` e `Glob`: arquivo que ela não pode ver está em `DENIED_READS`, com teste. **P1** se um `.env` puder aparecer numa busca.
- [ ] O gabarito (`agents/evals/`) e as respostas anteriores (`agents/.runs/`) continuam fora do alcance dela.
- [ ] `allowedTools` não limita nada, só dispensa a pergunta. Quem limita é `tools`.
- [ ] `childEnv` continua lista de permitidos; segredo da API ou do Langfuse não entra.
- [ ] Com `ANTHROPIC_BASE_URL` em outro servidor, nenhuma credencial da Anthropic sai: sem token do provedor, não roda. O `agents/.env` vence o ambiente (`withEnvFile`), porque o app do Claude já define `ANTHROPIC_BASE_URL`. **P1** se sair.
- [ ] `settingSources` só `project`; memória automática e conectores desligados; `claudeMdExcludes` tira todo `CLAUDE.md`. **P1** se o arquivo pessoal voltar a ser enviado: conferir o corpo do pedido com um servidor falso, não só as opções.
- [ ] Texto do modelo só vai ao terminal depois de `clean()`.
- [ ] Todo resultado confere `subtype`, `is_error` e `structured_output`, e passa pelo Zod.
- [ ] Texto que volta ao prompt (decisões) passa por `compileMemory`: uma linha por decisão, sem `<`, e nenhuma decisão some. **P2** se um texto escrito pelo modelo puder abrir ou fechar um bloco do pedido.
- [ ] Comando novo da Iris entra no `Map` de `commands.ts`; ferramenta conferida, no `Map` de `guard.ts`.
- [ ] JSON Schema em draft-07.
- [ ] Nada é enviado ao Langfuse sem as três variáveis; `autoDetectResources` fica `false`, e falha no envio não derruba a resposta.
- [ ] Checagem de avaliação nova tem um exemplo errado que ela reprova.
- [ ] Decisão e nota só pelo comando do usuário; o agente nunca grava.
- [ ] Teste não chama o modelo. Mudança no papel ou numa skill pede rodar casos de avaliação (custa: pedir ao usuário).
- [ ] O SDK não entra no `package.json` da API.
