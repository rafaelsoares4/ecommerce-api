# BullMQ 6: o que a doc oficial diz

Lido em 30/12/2026, em docs.bullmq.io ([conexões](https://docs.bullmq.io/guide/connections), [job schedulers](https://docs.bullmq.io/guide/job-schedulers), [produção](https://docs.bullmq.io/guide/going-to-production), [desligamento](https://docs.bullmq.io/guide/workers/graceful-shutdown), [novas tentativas](https://docs.bullmq.io/guide/retrying-failing-jobs), [remoção](https://docs.bullmq.io/guide/queues/auto-removal-of-jobs)) e conferido no código da 6.9.10.

**Conexão**
- O worker exige `maxRetriesPerRequest: null`. Uma instância do ioredis passada sem isso lança erro; com opções, a biblioteca corrige e avisa.
- Queue e Worker podem dividir uma instância; o worker ainda abre uma cópia para os comandos que bloqueiam.
- *No código:* a instância que a aplicação passa não é fechada pelo BullMQ. Quem criou, fecha.
- A doc não fala de `commandTimeout`. Não usar em conexão de worker: o comando que bloqueia passa do prazo.

**Agendamento**
- `upsertJobScheduler(id, { every | pattern }, modelo)` cria ou atualiza: o mesmo id não duplica.
- O próximo job só nasce quando o anterior começa a ser processado; fila parada não acumula.
- *Medido no projeto:* se o Redis volta vazio, o agendamento some sem erro. Refazer o upsert no evento `ready` da conexão.
- Os "repeatable jobs" antigos saíram na 6.

**Falhas**
- Registrar `error` em Queue e em Worker.
- Sem `attempts`, job que falha não é repetido; sem `backoff`, a repetição é imediata.
- Worker que cai deixa o job "stalled", e outro o refaz (cerca de 30 s). O mesmo job pode rodar duas vezes.
- Concluídos e falhos ficam para sempre, salvo `removeOnComplete` e `removeOnFail`.

**Desligamento**
- `worker.close()` espera os jobs em curso, sem prazo próprio.
- *Medido no projeto:* com o Redis fora do ar, `close()` não termina; `close(true)` termina na hora.

**Servidor**
- `maxmemory-policy=noeviction` é obrigatório. Persistência (AOF) é recomendada.

**Neste projeto:** a fila guarda só o agendamento, refeito a cada conexão, e o que vence está no Postgres. Não fixamos `attempts`, porque o job seguinte refaz a busca.
