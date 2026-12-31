# Claude Agent SDK (TypeScript) 0.3: o que a doc oficial diz

Lido em 30 e 31/12/2026, em code.claude.com ([visão geral](https://code.claude.com/docs/en/agent-sdk/overview), [referência](https://code.claude.com/docs/en/agent-sdk/typescript), [permissões](https://code.claude.com/docs/en/agent-sdk/permissions), [skills](https://code.claude.com/docs/en/agent-sdk/skills), [saída estruturada](https://code.claude.com/docs/en/agent-sdk/structured-outputs)) e langfuse.com ([integração](https://langfuse.com/integrations/frameworks/claude-agent-sdk-js)); conferido no `sdk.d.ts` da 0.3.358. A referência foi lida em parte.

**Permissões**
- `tools` define quais ferramentas nativas existem. `allowedTools` só libera sem perguntar; não restringe.
- Ordem: hooks → regras de negação → regras de pergunta → modo → regras de liberação → `canUseTool`. Hook que libera não passa por cima de uma negação.
- `dontAsk` nega o que pediria confirmação.
- Uma negação de `Read` vale também para os resultados de Grep e Glob. *Medido:* inclusive em subpastas (`agents/.env`). Um hook `PreToolUse` não faz isso: só vê a chamada.
- `permissions.blockReadsOutsideWorkingDirectories` barra leitura fora da pasta. *Medido:* funciona pela opção `settings`, sem o hook.
- `onFailure: 'block'` no hook bloqueia a chamada quando o próprio hook falha. *Medido:* vale no `PreToolUse`; no `PostToolUse` o resultado segue para o modelo mesmo assim. Para segurar, o hook captura o erro e devolve `continue: false`.
- `PostToolUse` pode trocar o que o modelo recebe com `updatedToolOutput`, também nas ferramentas nativas ([hooks](https://code.claude.com/docs/en/agent-sdk/hooks)). *Medido* em `Read` e `Grep`.
- Um agente de `.claude/agents/` aceita `hooks` no frontmatter, que valem só enquanto ele roda. *Medido:* não carregam em pasta não marcada como confiável; as regras de `permissions.deny` do projeto, sim. *Medido:* com `onFailure: block` no frontmatter, junto do `matcher`, um hook que sai com 1 não bloqueia; `|| exit 2` no comando bloqueia.
- Hooks do mesmo evento rodam em paralelo sobre a saída original: um não vê o que o outro trocou.
- `disallowedTools` no frontmatter de um agente, com um padrão (`Bash(curl *)`), tira a ferramenta inteira.

**Configuração**
- `settingSources` ausente carrega usuário, projeto e local. `['project']` traz CLAUDE.md, skills, configurações e hooks do projeto. *Medido:* traz também o `~/.claude/CLAUDE.md` quando o projeto fica dentro da pasta do usuário; `settings.claudeMdExcludes` tira.
- A memória automática carrega de qualquer jeito; `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` desliga.
- `strictMcpConfig: true` ignora servidores MCP do projeto, do usuário e conectores.
- `env` substitui o ambiente do processo filho inteiro.
- `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` desliga telemetria e busca de atualização. *Medido:* com `ANTHROPIC_BASE_URL` em outro servidor, sem ela ainda havia conexão com `api.anthropic.com`; com ela, não.
- Com `skills` e uma lista em `tools`, `Skill` precisa estar na lista.

**Resultado**
- Conferir `subtype === 'success'`, `is_error` e a presença de `structured_output`.
- `outputFormat` exige JSON Schema draft-07: `z.toJSONSchema(schema, { target: 'draft-7' })`.
- `total_cost_usd` e `maxBudgetUsd` são estimativas do cliente; o gasto pode passar um pouco do teto.

**Autenticação**
- `ANTHROPIC_API_KEY` cobra da API. *Medido:* sem chave, usa o login do Claude Code da máquina; a doc diz que esse uso consome os limites do plano.
- `ANTHROPIC_BASE_URL` e `ANTHROPIC_AUTH_TOKEN` apontam para outro servidor no formato da Anthropic ([doc](https://code.claude.com/docs/en/llm-gateway-connect)); a doc não diz se modelos que não são Claude têm suporte. *Medido*, com servidor falso: funciona sem login do Claude; **sem `ANTHROPIC_AUTH_TOKEN`, o SDK manda o login do Claude para esse servidor**, e `ANTHROPIC_API_KEY`, se existir, vai junto com o token. Modelo desconhecido recebe um preço fictício, e `maxBudgetUsd` o aplica.
- *Medido:* o terminal do app do Claude já traz `ANTHROPIC_BASE_URL=https://api.anthropic.com`, e `process.loadEnvFile` não sobrescreve o que existe. O OpenRouter aceita o formato da Anthropic com modelo aberto, ferramentas e saída estruturada (Nemotron 3 Ultra gratuito, 30/12/2026).
- Produto de terceiros não pode oferecer login do claude.ai sem aprovação da Anthropic.

**Langfuse**
- `@langfuse/otel` 6.3 aceita `@opentelemetry/sdk-node` de 0.202 a menos de 0.300: não subir para 0.30x.
- Criar a instrumentação depois de `sdk.start()` e usar o `query` que ela devolve. `sdk.shutdown()` no fim envia o que falta.
- *Medido:* a opção `mask` do `LangfuseSpanProcessor` não alcança os campos da instrumentação do Agent SDK, e sem `baseUrl` ele envia para a nuvem do Langfuse.
- *Medido:* `shutdown()` rejeita quando o envio falha, e o `NodeSDK` manda por padrão nome e id da máquina, usuário e linha de comando (`autoDetectResources: false` desliga).
