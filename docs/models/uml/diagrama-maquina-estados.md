# UML — Diagrama de Estados da Senha

Estados e transições conforme `backend/src/domain/estados.mjs`. Os estados finais não possuem transições de saída.

```mermaid
stateDiagram-v2
    [*] --> EMITIDA
    EMITIDA --> AGUARDANDO
    AGUARDANDO --> CHAMADA
    AGUARDANDO --> DESCARTADA
    CHAMADA --> CHAMADA_NOVAMENTE
    CHAMADA --> EM_ATENDIMENTO: compareceu na 1a chamada
    CHAMADA_NOVAMENTE --> EM_ATENDIMENTO: compareceu na 2a chamada
    CHAMADA_NOVAMENTE --> NAO_COMPARECEU: ausência após 2 chamadas
    EM_ATENDIMENTO --> ATENDIDA
    ATENDIDA --> [*]
    NAO_COMPARECEU --> [*]
    DESCARTADA --> [*]
```

## Estados
- `EMITIDA`: senha criada.
- `AGUARDANDO`: senha disponível na fila.
- `CHAMADA`: primeira chamada realizada.
- `CHAMADA_NOVAMENTE`: segunda e última chamada realizada.
- `EM_ATENDIMENTO`: atendimento iniciado.
- `ATENDIDA`: atendimento concluído (final).
- `NAO_COMPARECEU`: cliente não compareceu após duas chamadas (final).
- `DESCARTADA`: senha removida da fila sem atendimento (final).

A API valida as transições no backend; não é permitido realizar uma terceira chamada nem reabrir um estado final.
