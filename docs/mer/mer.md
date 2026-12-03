# Modelo Entidade-Relacionamento (MER)

**Fonte:** `backend/database/schema.sql` (MySQL 8.0).  
**Escopo:** as cinco tabelas persistentes declaradas no schema atual. Este documento descreve a estrutura encontrada no código; não propõe alterações no banco.

## Diagrama

```mermaid
erDiagram
    USUARIOS ||--o{ GUICHES : "atendente_atual_id"
    USUARIOS o|--o{ SENHAS : "atendente_id"
    GUICHES o|--o{ SENHAS : "guiche_id"
    USUARIOS o|--o{ AUDITORIA_EVENTOS : "usuario_id"
    SENHAS o|--o{ AUDITORIA_EVENTOS : "senha_id"
    GUICHES o|--o{ AUDITORIA_EVENTOS : "guiche_id"
    USUARIOS o|--o{ EXPEDIENTE_DIARIO : "encerrado_por / reaberto_por"

    USUARIOS {
        int id PK
        varchar nome
        varchar login UK
        varchar email UK
        varchar senha_hash
        enum perfil
        tinyint ativo
        datetime criado_em
        datetime atualizado_em
    }
    GUICHES {
        int id PK
        int numero UK
        varchar descricao
        tinyint ativo
        int atendente_atual_id FK
        datetime criado_em
        datetime atualizado_em
    }
    SENHAS {
        bigint id PK
        varchar codigo UK
        enum tipo
        date data_referencia
        smallint sequencial
        enum status
        int guiche_id FK
        int atendente_id FK
        datetime emitida_em
        datetime primeira_chamada_em
        datetime segunda_chamada_em
        datetime inicio_atendimento_em
        datetime fim_atendimento_em
        int tempo_atendimento_segundos
        datetime atualizado_em
    }
    AUDITORIA_EVENTOS {
        bigint id PK
        int usuario_id FK
        bigint senha_id FK
        int guiche_id FK
        varchar acao
        json detalhes
        varchar ip_origem
        datetime criado_em
    }
    EXPEDIENTE_DIARIO {
        date data_referencia PK
        tinyint encerrado_manualmente
        datetime encerrado_em
        int encerrado_por FK
        datetime reaberto_em
        int reaberto_por FK
        enum ultimo_tipo_chamado
        datetime criado_em
        datetime atualizado_em
    }
```

## Entidades e atributos

### USUARIOS
- **PK:** `id` (`INT UNSIGNED`).
- Campos: `nome VARCHAR(120)`, `login VARCHAR(60)` (único), `email VARCHAR(120)` (único, aceita NULL), `senha_hash VARCHAR(255)`, `perfil ENUM('atendente','gestor')`, `ativo TINYINT(1)`, `criado_em DATETIME`, `atualizado_em DATETIME`.
- Representa os agentes internos que acessam o sistema. O cliente que emite senha não possui cadastro nesta tabela.

### GUICHES
- **PK:** `id` (`INT UNSIGNED`).
- Campos: `numero INT UNSIGNED` (único), `descricao VARCHAR(100)`, `ativo TINYINT(1)`, `atendente_atual_id INT UNSIGNED` (FK opcional), datas de criação/atualização.
- A FK `atendente_atual_id` referencia `usuarios.id`; ao excluir o usuário, o vínculo atual é definido como NULL.

### SENHAS
- **PK:** `id` (`BIGINT UNSIGNED`).
- Campos: `codigo VARCHAR(20)` (único), `tipo ENUM('SP','SG','SE')`, `data_referencia DATE`, `sequencial SMALLINT UNSIGNED`, `status ENUM('EMITIDA','AGUARDANDO','CHAMADA','CHAMADA_NOVAMENTE','EM_ATENDIMENTO','ATENDIDA','NAO_COMPARECEU','DESCARTADA')`, FKs opcionais `guiche_id` e `atendente_id`, horários de emissão/chamadas/início/fim, `tempo_atendimento_segundos INT UNSIGNED` e `atualizado_em`.
- Há unicidade composta em `(data_referencia, tipo, sequencial)`, além de índices para consulta por status, data, tipo e chamada.

### AUDITORIA_EVENTOS
- **PK:** `id` (`BIGINT UNSIGNED`).
- Campos: FKs opcionais `usuario_id`, `senha_id`, `guiche_id`; `acao VARCHAR(60)`, `detalhes JSON`, `ip_origem VARCHAR(45)` e `criado_em DATETIME`.
- Registra eventos operacionais/administrativos e preserva o evento mesmo quando uma entidade relacionada é removida, pois as FKs usam `ON DELETE SET NULL`.

### EXPEDIENTE_DIARIO
- **PK:** `data_referencia DATE`.
- Campos: `encerrado_manualmente TINYINT(1)`, `encerrado_em DATETIME`, FKs opcionais `encerrado_por` e `reaberto_por`, `reaberto_em DATETIME`, `ultimo_tipo_chamado ENUM('SP','SG','SE')`, `criado_em` e `atualizado_em`.
- Mantém o estado do expediente e o último tipo chamado para persistir a alternância diária.

## Relacionamentos e cardinalidades

| Origem | Destino | Cardinalidade | Regra de integridade |
|---|---|---|---|
| USUARIOS | GUICHES | Um usuário pode estar associado a vários guichês; cada guichê tem zero ou um atendente atual | `guiches.atendente_atual_id → usuarios.id`, `ON DELETE SET NULL` |
| USUARIOS | SENHAS | Um usuário pode atender várias senhas; cada senha tem zero ou um atendente associado | `senhas.atendente_id → usuarios.id`, `ON DELETE SET NULL` |
| GUICHES | SENHAS | Um guichê pode estar associado a várias senhas; cada senha tem zero ou um guichê | `senhas.guiche_id → guiches.id`, `ON DELETE SET NULL` |
| USUARIOS | AUDITORIA_EVENTOS | Um usuário pode gerar vários eventos; cada evento pode ter zero ou um usuário | `auditoria_eventos.usuario_id → usuarios.id`, `ON DELETE SET NULL` |
| SENHAS | AUDITORIA_EVENTOS | Uma senha pode aparecer em vários eventos; cada evento pode referenciar zero ou uma senha | `auditoria_eventos.senha_id → senhas.id`, `ON DELETE SET NULL` |
| GUICHES | AUDITORIA_EVENTOS | Um guichê pode aparecer em vários eventos; cada evento pode referenciar zero ou um guichê | `auditoria_eventos.guiche_id → guiches.id`, `ON DELETE SET NULL` |
| USUARIOS | EXPEDIENTE_DIARIO | Um usuário pode encerrar/reabrir expedientes em várias datas; cada registro tem zero ou um usuário em cada papel | `encerrado_por` e `reaberto_por` referenciam `usuarios.id`, `ON DELETE SET NULL` |

**Observação sobre a tabela EXPEDIENTE_DIARIO:** existem duas FKs independentes para USUARIOS (`encerrado_por` e `reaberto_por`); o diagrama resume ambas em uma relação visual.

## Restrições relevantes

- Todas as tabelas usam InnoDB e charset/collation `utf8mb4`.
- Campos de identificador e várias FKs são `UNSIGNED`; tipos numéricos e enums devem ser lidos conforme o schema.
- As relações opcionais aceitam NULL e usam `ON DELETE SET NULL` e `ON UPDATE CASCADE`.
- A chave primária de `EXPEDIENTE_DIARIO` é a própria data de referência.
- Este MER foi extraído do schema versionado. Alterações futuras em `schema.sql` devem ser refletidas neste documento.
