# UML — Diagrama de Casos de Uso

O diagrama resume os atores e as funções descritas em `docs/requirements/casos-de-uso.md` e nos requisitos funcionais. O Gestor é um Atendente com permissões adicionais.

```mermaid
flowchart LR
    AC([Cliente / AC])
    AA([Atendente / AA])
    G([Gestor])
    subgraph SYS["nassauTickets — Controle de Atendimento"]
        UC01((Emitir senha))
        UC02((Acompanhar painel))
        UC03((Autenticar))
        UC04((Selecionar guichê))
        UC05((Chamar próxima senha))
        UC06((Chamar novamente))
        UC07((Iniciar atendimento))
        UC08((Finalizar atendimento))
        UC09((Registrar não comparecimento))
        UC10((Encerrar ou reabrir expediente))
        UC11((Consultar e exportar relatórios))
        UC12((Gerenciar usuários e guichês))
    end
    AC --- UC01
    AC --- UC02
    AA --- UC03
    AA --- UC04
    AA --- UC05
    AA --- UC06
    AA --- UC07
    AA --- UC08
    AA --- UC09
    G --- UC10
    G --- UC11
    G --- UC12
    G -. permissões herdadas .-> AA
```

## Notas
- O cliente é anônimo e utiliza apenas o totem e o painel público.
- Atendentes autenticados operam o terminal e os guichês.
- O Gestor possui as funções de atendente e, adicionalmente, administra cadastros, relatórios e expediente.
- O agente Sistema é representado como comportamento interno, não como usuário humano.
