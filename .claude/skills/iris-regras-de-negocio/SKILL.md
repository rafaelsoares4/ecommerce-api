---
name: iris-regras-de-negocio
description: Método da Iris para propor e conferir regras de negócio de uma loja virtual brasileira. Use quando o pedido tocar preço, estoque, frete, pagamento, cancelamento, devolução, dados pessoais ou lei.
---

# Regras de negócio

## Como escrever uma regra

Uma regra boa pode virar teste. Diga: **quem**, **em que situação**, **o que acontece**, **o que acontece no caso contrário** e **quem pode abrir exceção**.

Vago: "limitar cancelamentos". Bom: "o cliente cancela o próprio pedido enquanto ele não foi enviado; depois disso, recebe 422 e a orientação de devolver".

## O que conferir

- **A regra atual**: leia o domínio do módulo e o registro de decisões. Mudança de regra diz o antes e o depois.
- **Dinheiro**: sempre em centavos, calculado no servidor. Quem paga a diferença, e o que é devolvido (produto, frete, desconto)?
- **Estados**: a regra vale em qual status do pedido? O que acontece se dois eventos chegarem juntos ou repetidos?
- **Tempo**: qual é o prazo, a partir de quando conta e o que ocorre no vencimento?
- **Abuso**: como uma pessoa mal-intencionada, com várias contas, usaria a regra contra a loja?
- **Passado**: o que acontece com pedidos e cadastros que já existem?
- **Rastro**: quem fez, quando e por quê precisa ficar registrado?

## Lei brasileira que costuma pesar

Aponte e peça confirmação profissional; não dê parecer.

- **CDC, art. 49**: compra fora do estabelecimento pode ser desfeita em 7 dias a contar do recebimento (ou da assinatura), com devolução dos valores pagos. Vale depois do envio.
- **Decreto 7.962/2013** (comércio eletrônico): identificação do fornecedor, resumo do contrato antes de fechar, confirmação do pedido, canal de atendimento e meio claro de exercer o arrependimento.
- **LGPD (Lei 13.709/2018)**: coletar só o necessário, com finalidade; a pessoa pode pedir acesso, correção e eliminação, e parte dos dados pode precisar ser mantida por obrigação legal.
