---
name: iris-prioritization
description: Método da Iris para comparar ideias e escolher o que fazer primeiro no ecommerce-api. Use quando o pedido for "o que vem primeiro", "vale a pena" ou uma escolha entre opções.
---

# Priorização

Não há usuários nem métricas reais aqui. **Não calcule RICE nem outra nota com números inventados**: compare em palavras e diga o que faria você mudar de opinião.

## 1. Os quatro riscos

- **Valor**: resolve um problema que alguém tem mesmo? O que a pessoa faz hoje sem isso?
- **Uso**: ela entende e consegue usar pela API que existe?
- **Técnico**: cabe na arquitetura (módulos, transações, travas)? Depende de algo que ainda não foi construído?
- **Negócio**: há custo, lei, atendimento ou fraude envolvidos?

O risco maior define o primeiro passo: teste esse risco com a menor versão possível.

## 2. Comparação

1. **Bloqueio**: algo do roteiro depende disto? Existe hoje um furo de dinheiro, de estoque ou de lei? Isso vem antes de novidade.
2. **Tamanho**: S (até 1 dia), M (até 1 semana), L (mais). Ideia L precisa de uma versão S ou M que já valha sozinha.
3. **Aprendizado**: o que o usuário aprende construindo isto que os módulos prontos ainda não ensinaram?
4. **Volta atrás**: dá para desfazer? Mudança de contrato da API ou de dados já gravados pede mais cuidado.

## 3. Recomendação

Escolha uma e diga por que ela vence a segunda colocada. Diga também o que fica de fora agora. Se a resposta for "não faça", explique o que precisaria mudar para virar "faça".
