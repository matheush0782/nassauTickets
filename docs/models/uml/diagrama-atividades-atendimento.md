# UML — Diagrama de Atividades do Atendimento

Fluxo principal e alternativa de não comparecimento, conforme as transições implementadas na máquina de estados do backend.

```mermaid
flowchart TD
    A([Início]) --> B[Cliente escolhe SP, SG ou SE]
    B --> C[API valida expediente e emite senha]
    C --> D[Senha entra em AGUARDANDO]
    D --> E{Guichê livre e expediente permite chamar?}
    E -- Não --> F[Aguardar disponibilidade]
    F --> E
    E -- Sim --> G[Backend seleciona senha pela prioridade e FIFO]
    G --> H[Senha passa para CHAMADA]
    H --> I[Painel atualiza e anuncia senha]
    I --> J{Cliente compareceu?}
    J -- Sim --> K[Atendente inicia atendimento]
    K --> L[Senha passa para EM_ATENDIMENTO]
    L --> M[Atendente finaliza]
    M --> N[Senha passa para ATENDIDA]
    N --> O([Fim])
    J -- Não --> P[Atendente realiza segunda chamada]
    P --> Q[Senha passa para CHAMADA_NOVAMENTE]
    Q --> R{Cliente compareceu após rechamada?}
    R -- Sim --> K
    R -- Não --> S[Registrar NAO_COMPARECEU]
    S --> O
```

## Regras representadas
- A seleção da próxima senha é feita no backend e respeita a alternância SP → SE/SG → SP, preferência de SE sobre SG e FIFO dentro do tipo.
- O cliente pode comparecer na primeira ou na segunda chamada.
- Após a segunda chamada sem comparecimento, a senha é encerrada como `NAO_COMPARECEU`.
- Uma senha em atendimento é finalizada antes de o guichê receber outra chamada.
