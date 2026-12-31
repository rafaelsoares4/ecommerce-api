# Performance

O que pesa é o que cresce com clientes, pedidos ou requisições. Laço sobre lista pequena e fixa não é ponto. Otimização sem medida é, no máximo, P3.

Consultas, índices e transações: [prisma-postgres.md](prisma-postgres.md). Limites de entrada: [zod-validation.md](zod-validation.md) e [security.md](security.md).

**P2** quando piora com o crescimento num caminho de requisição; **P1** se derruba o processo (memória sem limite, event loop preso por entrada do usuário).

## Algoritmo

- [ ] `find`, `includes` ou `filter` dentro de laço, com as duas listas crescendo: montar um `Map` ou `Set` antes.
- [ ] `reduce` ou laço que copia o acumulador a cada volta (`[...acc, x]`, `{ ...acc }`): custo quadrático. Acrescentar no lugar.
- [ ] `Math.max(...lista)` e `push(...lista)` com lista sem limite estouram a pilha.
- [ ] Ordenar, compilar expressão regular ou montar formatador de data uma vez, fora do laço.

## Event loop e concorrência

- [ ] Nada síncrono e pesado na requisição: `*Sync` de `fs` e `crypto`, `JSON.parse` de corpo enorme.
- [ ] Expressão regular sobre entrada do usuário sem repetição aninhada (`(a+)+`), com tamanho máximo antes.
- [ ] `Promise.all` sobre lista sem limite dispara tudo de uma vez e esgota o pool: lotes com teto. Dentro de transação, ver o guia do Prisma.
- [ ] `forEach(async …)` não espera nem propaga erro: `for…of` ou `Promise.all`. Se esconde falha de gravação, é P1.

## Memória e recursos

- [ ] `Map`, lista ou cache no nível do módulo tem tamanho máximo ou validade.
- [ ] `setInterval`, `on(...)` e assinaturas têm a limpeza correspondente, e nunca nascem dentro da requisição.
- [ ] Cliente de banco, Redis ou HTTP é compartilhado, não criado por requisição.
- [ ] Lista que pode ser grande é processada em páginas, não carregada inteira.
