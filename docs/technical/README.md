# Documentação técnica

Documentação de desenvolvimento do **ecommerce-api**: o que foi construído, com quais tecnologias, como as peças se encaixam e por que cada decisão foi tomada. Estado em 31/12/2026 (branch `feat/payments`).

| Documento | Conteúdo |
|---|---|
| [01-visao-geral-e-stack.md](01-visao-geral-e-stack.md) | O que é o projeto, roteiro, estado atual, estrutura de pastas e cada tecnologia com versão, papel e armadilhas. |
| [02-arquitetura.md](02-arquitetura.md) | Monólito modular, os dois padrões de módulo, ciclo de uma requisição, erros, configuração, banco e Redis. |
| [03-modulos-e-dados.md](03-modulos-e-dados.md) | Cada módulo (health, auth, customers, catalog, cart, inventory, shipping, orders, payments, jobs): rotas, regras, tabelas. Modelo de dados e migrações. |
| [schema.dbml](schema.dbml) | Todas as tabelas e relações em DBML, para abrir no [dbdiagram.io](https://dbdiagram.io/d). |
| [04-qualidade-e-fluxo.md](04-qualidade-e-fluxo.md) | Testes, CI, ruleset da main, segurança, fluxo de trabalho com o Rev e a revisão de segurança. |
| [05-decisoes.md](05-decisoes.md) | Registro de decisões (estilo ADR), com data, contexto, alternativas e consequências. |

## Relação com os outros documentos

- [ARCHITECTURE.md](../../ARCHITECTURE.md) é a fonte das **regras** que o código segue. Esta pasta explica e contextualiza; se as duas discordarem, vale o ARCHITECTURE.md e esta pasta deve ser corrigida.
- [docs/review/](../review/README.md) são os checklists do Rev, e [docs/review/sources/](../review/sources/README.md) os resumos das documentações oficiais por versão.
- [docs/agents/](../agents/README.md) cobre os agentes que apoiam o projeto (Rev e Iris) e o material de estudo sobre eles.
- [README.md](../../README.md) cobre como rodar o projeto e a lista de rotas.

## Como manter

Atualize esta pasta no mesmo PR que muda o que ela descreve: módulo novo (seção em 03), tecnologia nova ou troca de versão (01), decisão de arquitetura (05, com a data). Número de versão vem do `package-lock.json`. O `index.html` repete números e versões: atualize-o no mesmo PR que muda 01 a 05. Mudança no `prisma/schema.prisma` atualiza o `schema.dbml` e o diagrama do `index.html`.
