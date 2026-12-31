# Clean code

A pergunta de fundo: quem não escreveu este código entende na primeira leitura e consegue mudar sem quebrar? Indentação, aspas e ordem de import são do Prettier e do ESLint, não da revisão.

Quase tudo aqui é **P3**. Vira **P2** quando convida a um bug: nome que mente sobre o que faz, regra duplicada que precisa mudar em dois lugares, efeito escondido.

## Nomes

- [ ] O nome diz o que a coisa guarda ou faz. `data`, `info`, `result`, `tmp` só em escopo de poucas linhas.
- [ ] Nome e comportamento batem: `getX` não grava, plural é lista, `isX` devolve booleano.
- [ ] Booleano se lê como sim ou não (`isActive`, `hasStock`). Unidade no nome quando importa (`timeoutMs`, `priceCents`).
- [ ] O mesmo conceito tem o mesmo nome no módulo inteiro.

## Condições e fluxo

- [ ] Caso de erro sai cedo; o caminho principal fica sem indentação extra. Mais de dois ou três níveis pede extração.
- [ ] Condição na forma positiva; com `else`, o caso positivo vem primeiro.
- [ ] Condição com vários termos vira uma constante ou função com nome.
- [ ] **Escolher o que executar por nome (comando, ferramenta, evento) é um `Map` de nome para função**, não um `switch` que cresce a cada caso. Dois casos curtos podem ficar. `Map`, e não objeto: em objeto, `constructor` vem do protótipo.
- [ ] `switch` fica para união discriminada, exaustivo com `never` ([typescript.md](typescript.md)): ali o compilador avisa quando falta um caso, e um `Map` não.

## Funções

- [ ] Uma função faz uma coisa, num nível de abstração. O tamanho sozinho não é problema; misturar leitura, regra e gravação é.
- [ ] Objeto nomeado a partir de 3 argumentos. Booleano solto na chamada (`render(true)`) vira opção com nome ou duas funções.
- [ ] Efeito colateral aparece no nome. Sem mutação de argumento recebido; `const` por padrão.
- [ ] Função que só repassa a chamada, com os mesmos argumentos, sai. Fica se é a fronteira do módulo ou a porta de um adaptador.

## Estrutura

- [ ] Sem abstração para um futuro que não chegou: interface com uma implementação só faz sentido como porta (hexagonal).
- [ ] Regra ou bloco não trivial repetido vai para um lugar só. Semelhança por acaso não conta.
- [ ] Número ou texto com significado tem nome (`FULL_DECISIONS`, não `10`).
- [ ] Nada de `utils`, `helpers` ou `misc` guardando regra de domínio.

## Comentários e sobras

- [ ] Comentário explica o **porquê**: regra, armadilha, escolha. O que a linha faz, o nome conta. JSDoc curto em função exportada não óbvia.
- [ ] Código comentado, código morto, `console.log` (fora de linha de comando) e `TODO` sem contexto não entram.
