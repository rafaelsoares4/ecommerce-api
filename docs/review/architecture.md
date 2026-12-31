# Arquitetura

Fonte da verdade: [ARCHITECTURE.md](../../ARCHITECTURE.md). Este guia lista o que conferir no diff.

## Fronteiras

- [ ] Um módulo só importa de outro o que esse outro **exporta no `*.module.ts`** (service ou porta). Import de `../outro-modulo/*.repository`, de tipos internos ou de `dto/` alheio é **P1**.
- [ ] `src/shared/` não importa nada de `src/modules/`.
- [ ] Nada importa de `src/generated/prisma` fora de repositórios, `shared/database` e mappers da infra.
- [ ] Módulo novo escolhe **camadas** ou **hexagonal** e segue o modelo inteiro. Padrão misto é P2.

## Módulo em camadas (catalog, customers, auth, cart)

- **Controller**: só HTTP. Lê DTO, chama o service, devolve. Sem regra de negócio, sem Prisma, sem `try/catch` para traduzir erro (o `ApplicationErrorFilter` faz isso).
- **Service**: regras e orquestração. Lança `DomainError`, `NotFoundError`, `ConflictError` (`shared/errors`), nunca `HttpException`.
- **Repository**: só Prisma. Devolve tipos do módulo (`*.types.ts`), não o tipo cru do Prisma para fora.
- **Regras puras** (como `catalog-rules.ts`): funções sem I/O, testadas sem banco. Regra que dá para escrever pura e está no service misturada com I/O é P3 (P2 se ficou sem teste por isso).

## Módulo hexagonal (inventory, orders, payments)

- [ ] `domain/` não importa `@nestjs/*`, Prisma, `infra/` nem bibliotecas de I/O. Violação é **P1**.
- [ ] Entidades garantem as próprias invariantes (construtor ou fábrica que valida; sem setters públicos que pulem a regra).
- [ ] `application/` depende só de portas (interfaces) declaradas ali; a ligação porta → adaptador fica no `*.module.ts`.
- [ ] Caso de uso que grava em mais de um agregado usa `UnitOfWork`.
- [ ] Mappers convertem linha do banco ↔ entidade; a entidade não conhece a linha.

## Regras de domínio do projeto

- [ ] **Dinheiro em centavos inteiros** (`Money`, `*_cents` inteiro no banco). `number` com fração, `Float` ou `Decimal` para preço é **P1**.
- [ ] **Preço congelado no pedido**: o item do pedido copia preço, nome e SKU no momento da compra.
- [ ] **Estoque**: baixa condicional atômica (`updateMany` com `stock: { gte: n }` e conferência do `count`, ou `UPDATE … SET on_hand = on_hand + delta WHERE … AND on_hand + delta >= 0 RETURNING on_hand` em SQL cru quando o saldo final precisa ser gravado). Ler, calcular e gravar em passos separados sem lock é **P1** (race condition).
- [ ] **Nada se apaga** do que um pedido referencia: arquivar, não deletar.
- [ ] **Máquinas de estado** (produto, pedido, pagamento): transição validada numa função/entidade única; mudar `status` direto no repositório sem passar pela regra é P1.
- [ ] **Idempotência**: checkout com `Idempotency-Key`; webhook deduplicado pelo id do evento.
- [ ] **Eventos** gravados na mesma transação da mudança (outbox), nunca publicados antes do commit.

## Autorização

- [ ] Rota que muda dado ou expõe dado não público tem `@RequirePermissions(...)` (na classe ou no método). Rota admin sem permissão é **P1**.
- [ ] Rotas pedem **permissões**, nunca papéis. Checar `role === 'admin'` no código é P2.
- [ ] Autorização por recurso (o cliente só vê o que é dele) é conferida no service/caso de uso, filtrando pelo dono na consulta, e responde **404**, não 403.

## Erros e contrato HTTP

- Regra violada → 422 (`DomainError`); não encontrado ou não é seu → 404; único repetido → 409 pela constraint do banco (`uniqueViolation`); entrada inválida → 400 com `issues`.
- Criação responde 201 com o recurso; ação sem corpo responde 204 (`@HttpCode`).
- Listas paginam por cursor (`{ items, nextCursor }`), com `limit` máximo no DTO. Lista sem limite é P2.
- Visões separadas para público e admin (`*.views.ts`). Campo interno (custo, status de rascunho, hash, notas) vazando na rota pública é **P1**.
- `GET` não muda nada. Ação que não é criar, trocar ou apagar é um `POST` em sub-recurso, como as que já existem.
- Mudança que quebra cliente (campo removido ou renomeado, tipo, status ou `code` de erro) é P2 e precisa estar dita no PR. Acrescentar campo opcional não quebra.
- 429 leva `Retry-After`; `cache-control` é `no-store`, a não ser em rota pública que declare outro.
- Rota nova ou alterada entra na lista de rotas do README e na documentação do módulo no mesmo PR.
