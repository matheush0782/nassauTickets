# Contrato da API REST — nassauTickets (v1.2)

Documento de alinhamento técnico da API REST para integração entre **Backend Base (Desenvolvedor 1)**, **Regras de Negócio e Fila (Desenvolvedor 2 — Matheus Kastberg)**, **Frontend React (Desenvolvedor 3 — Samuel Nikolas)** e **Documentação (Samuel Nikolas)**.

**Atualizado em 03/12/2026** após a integração completa do frontend com a API real (backend + MySQL 8.0.46). Mudanças desta versão: frontend migrado para as rotas canônicas (`/api/senhas/*`), decisões de alinhamento encerradas (seção 7) e registro das divergências de formato `snake_case` encontradas na integração (seção 8).

---

## 1. Convenções Gerais

- **Base URL:** `http://localhost:3001/api`
- **Formato:** `application/json; charset=utf-8`
- **Padrão de nomes de campos (JSON request e response):** `camelCase`
  - *Exceção conhecida:* `GET /api/guiches`, `GET /api/usuarios` e `GET /api/auditoria` ainda devolvem alguns campos em `snake_case` (seção 8). O frontend aceita os dois formatos.
- **Autenticação:** JWT enviado no cabeçalho HTTP:
  ```http
  Authorization: Bearer <token>
  ```
- **Perfis de acesso (RBAC):**
  - `publico`: Totem anônimo (AC) e Painel de Chamadas
  - `atendente`: Agente Atendente (AA)
  - `gestor`: Agente Atendente único com perfil adicional de Gestor

---

## 2. Envelope Padronizado de Resposta

### Sucesso (`2xx`)
```json
{
  "sucesso": true,
  "dados": {}
}
```

### Erro (`4xx` / `5xx`)
```json
{
  "sucesso": false,
  "erro": "Mensagem legível descrevendo o erro.",
  "mensagem": "Mensagem legível descrevendo o erro.",
  "codigo": "CODIGO_PADRAO_DO_ERRO"
}
```

Códigos HTTP utilizados:
- `200 OK` / `201 Created` — Operação concluída
- `400 Bad Request` (`VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_REFERENCE`) — Dados ou parâmetros inválidos
- `401 Unauthorized` (`UNAUTHORIZED`) — Token ausente, inválido, expirado ou credenciais inválidas
- `403 Forbidden` (`FORBIDDEN`) — Perfil sem permissão para o recurso
- `404 Not Found` (`NOT_FOUND`, `ROUTE_NOT_FOUND`, `EMPTY_QUEUE`) — Recurso ou fila vazia
- `409 Conflict` (`CONFLICT`, `DUPLICATE_ENTRY`, `SINGLE_GESTOR_LIMIT`, `TICKET_ALREADY_RESERVED`, `INVALID_TRANSITION`, `EXPEDIENTE_ENCERRADO`) — Conflito de estado ou concorrência
- `503 Service Unavailable` (`DATABASE_UNAVAILABLE`) — Banco MySQL indisponível

---

## 3. Endpoints

### Infraestrutura e Autenticação

| Método | Rota | Acesso | Entrada | Saída (dentro de `dados`) | Erros possíveis |
|---|---|---|---|---|---|
| `GET` | `/api/health` | Público | — | `{ status, servico, bancoDados, timestamp }` | `503` MySQL offline |
| `POST` | `/api/auth/login` | Público | `{ login, senha }` ou `{ usuario, senha }` | `{ token, usuario: { id, nome, login, email, perfil }, nome, perfil }` | `400` campos vazios, `401` credenciais inválidas/inativo |
| `GET` | `/api/auth/me` | `atendente`, `gestor` | — | `{ usuario: { id, nome, login, email, perfil, ativo } }` | `401` token ausente/inválido |

### Usuários (Cadastro pelo Gestor)

| Método | Rota | Acesso | Entrada | Saída (dentro de `dados`) | Erros possíveis |
|---|---|---|---|---|---|
| `GET` | `/api/usuarios` | `gestor` | Query: `?perfil=atendente\|gestor&ativo=true\|false` | `{ usuarios: [...] }` | `401`, `403` |
| `GET` | `/api/usuarios/:id` | `gestor` | — | `{ usuario }` | `404` |
| `POST` | `/api/usuarios` | `gestor` | `{ nome, login, email?, senha, perfil }` | `{ usuario }` | `400` validação, `409` login duplicado/limite gestor |
| `PUT` | `/api/usuarios/:id` | `gestor` | `{ nome?, email?, perfil?, senha? }` | `{ usuario }` | `400`, `404`, `409` |
| `PATCH` | `/api/usuarios/:id/status` | `gestor` | `{ ativo: boolean }` | `{ usuario }` | `400`, `404` |

> Não existe exclusão física de usuários: a desativação (`ativo = false`) preserva o histórico de auditoria. O hash da senha nunca é retornado.

### Guichês

| Método | Rota | Acesso | Entrada | Saída (dentro de `dados`) | Erros possíveis |
|---|---|---|---|---|---|
| `GET` | `/api/guiches` | `atendente`, `gestor` | Query: `?ativos=true` | `{ guiches: [...] }` | `401` |
| `POST` | `/api/guiches` | `gestor` | `{ numero, descricao?, ativo? }` | `{ guiche }` | `400`, `409` duplicado |
| `PUT` | `/api/guiches/:id` | `gestor` | `{ numero?, descricao?, ativo? }` | `{ guiche }` | `400`, `404`, `409` |
| `POST` | `/api/guiches/:id/ocupar` | `atendente`, `gestor` | — | `{ guiche }` | `400` inativo, `404`, `409` ocupado |
| `POST` | `/api/guiches/:id/liberar` | `atendente`, `gestor` | — | `{ guiche }` | `403` outro dono, `404` |
| `GET` | `/api/guiches/:id/atendimento-atual` | `atendente`, `gestor` | — | `{ senha \| null }` | `401` |

> Não existe exclusão física de guichês: `PUT /api/guiches/:id` com `ativo = false` desativa o guichê. Guichês inativos deixam de aparecer no terminal e no painel.

### Expediente Diário

| Método | Rota | Acesso | Entrada | Saída (dentro de `dados`) | Erros possíveis |
|---|---|---|---|---|---|
| `GET` | `/api/expediente` | Público | Query: `?data=YYYY-MM-DD` | `{ dataReferencia, encerradoManualmente, expedienteEncerrado, expedienteAberto, ultimoTipoChamado }` | — |
| `POST` | `/api/expediente/encerrar` | `gestor` | `{ data? }` | `{ dataReferencia, expedienteEncerrado, expedienteAberto, descartadas }` | `401`, `403`, `409` já encerrado |
| `POST` | `/api/expediente/reabrir` | `gestor` | `{ data? }` | `{ dataReferencia, expedienteEncerrado, expedienteAberto }` | `401`, `403`, `409` não encerrado |

### Senhas, Fila e Chamadas

| Método | Rota | Acesso | Entrada | Saída (dentro de `dados`) | Erros possíveis |
|---|---|---|---|---|---|
| `POST` | `/api/senhas` | Público (Totem AC) | `{ tipo: "SP" \| "SG" \| "SE" }` | `{ senha }` | `400` tipo inválido |
| `GET` | `/api/senhas/painel` | Público (Painel) | Query: `?limit=5` | `{ chamadas: [...] }` | — |
| `GET` | `/api/senhas/fila` | `atendente`, `gestor` | Query: `?tipo=SP` | `{ aguardando: [...], contagem: { SP, SG, SE, total }, ultimaChamada }` | `401` |
| `GET` | `/api/senhas` | `atendente`, `gestor` | Query: `?data=YYYY-MM-DD&tipo=&status=&limit=&offset=` | `{ senhas: [...] }` | `400` filtro inválido, `401` |
| `GET` | `/api/senhas/:id` | `atendente`, `gestor` | — | `{ senha }` | `401`, `404` |
| `POST` | `/api/senhas/reservar-proxima` | `atendente`, `gestor` | `{ guicheId }` (ou `{ guiche }`) | `{ senha }` | `400` guichê inativo, `404` fila vazia/guichê, `409` guichê com senha ativa / expediente encerrado |
| `POST` | `/api/senhas/:id/reservar` | `atendente`, `gestor` | `{ guicheId }` | `{ senha }` | `404`, `409` senha indisponível |
| `POST` | `/api/senhas/:id/chamar-novamente` | `atendente`, `gestor` | — | `{ senha }` | `404`, `409 INVALID_TRANSITION` |
| `POST` | `/api/senhas/:id/iniciar` | `atendente`, `gestor` | — | `{ senha }` | `404`, `409 INVALID_TRANSITION` |
| `POST` | `/api/senhas/:id/finalizar` | `atendente`, `gestor` | — | `{ senha }` | `404`, `409 INVALID_TRANSITION` |
| `POST` | `/api/senhas/:id/nao-compareceu` | `atendente`, `gestor` | — | `{ senha }` | `404`, `409 INVALID_TRANSITION` |
| `POST` | `/api/senhas/descartar-pendentes` | `gestor` | `{ data? }` | `{ dataReferencia, descartadas }` | `401`, `403` |
| `PATCH` | `/api/senhas/:id/status` | `atendente`, `gestor` | `{ status, guicheId?, atendenteId? }` | `{ senha }` | `400`, `404`, `409 INVALID_TRANSITION` |

> O resumo da fila devolve a contagem no objeto `contagem` (`{ SP, SG, SE, total }`); a camada `frontend/src/services/api.js` achata esses valores para `{ total, SP, SG, SE }` antes de entregá-los às telas.

### Auditoria e Relatórios

| Método | Rota | Acesso | Entrada | Saída (dentro de `dados`) | Erros possíveis |
|---|---|---|---|---|---|
| `GET` | `/api/auditoria` | `gestor` | Query: `?limite=50&offset=0&acao=&usuarioId=` | `{ eventos: [...] }` | `401`, `403` |
| `GET` | `/api/relatorios/senhas` | `gestor` | Query: `?periodo=diario\|mensal&referencia=...` | `{ senhas: [...] }` | `400`, `401`, `403` |

> **Limitações da auditoria:** o endpoint não aceita filtro de período e não informa o total de eventos. Por isso a tela de Relatórios (aba Auditoria) navega por páginas de 20 eventos (`limite=21` para saber se existe próxima página) e filtra apenas por ação e usuário, sempre em ordem decrescente de data. A exportação CSV respeita os filtros aplicados.

### Aliases de Compatibilidade

O backend mantém aliases (`GET /api/painel/ultimas-chamadas`, `GET /api/fila/resumo`, `POST /api/atendimentos/chamar-proxima`, `POST /api/senhas/:id/chamar-novamente`) para não quebrar versões anteriores do frontend.

| Alias no Backend | Rota Canônica | Acesso |
|---|---|---|
| `GET /api/painel/ultimas-chamadas` | `GET /api/senhas/painel` | Público |
| `GET /api/fila/resumo` | `GET /api/senhas/fila` | `atendente`, `gestor` |
| `POST /api/atendimentos/chamar-proxima` | `POST /api/senhas/reservar-proxima` | `atendente`, `gestor` |

Desde a v1.2 o frontend usa **somente as rotas canônicas** (`/api/senhas/painel`, `/api/senhas/fila`, `/api/senhas/reservar-proxima`); os aliases ficam mantidos para clientes antigos e podem ser removidos numa versão futura.

---

## 4. Modelos de Dados (`camelCase`)

- **Usuário:** `{ id, nome, login, email, perfil, ativo, criadoEm, atualizadoEm }` (o hash da senha nunca é exposto).
- **Guichê:** `{ id, numero, descricao, ativo, atendenteAtualId, atendenteNome, atendenteLogin, criadoEm, atualizadoEm }`.
- **Senha:** `{ id, codigo, numero, tipo, dataReferencia, sequencial, status, guicheId, guicheNumero, guiche, atendenteId, atendenteNome, atendenteLogin, atendente, emitidaEm, primeiraChamadaEm, segundaChamadaEm, chamadas, inicioAtendimentoEm, inicioEm, fimAtendimentoEm, fimEm, tempoAtendimentoSegundos, atualizadoEm }`.
- **Evento de Auditoria:** `{ id, usuarioId, usuarioLogin, usuarioNome, senhaId, senhaCodigo, guicheId, guicheNumero, acao, detalhes, ipOrigem, criadoEm }`.

> **Nota de compatibilidade:** O modelo de Senha expõe aliases (`numero`/`codigo`, `guiche`/`guicheNumero`, `atendente`/`atendenteNome`, `inicioEm`/`inicioAtendimentoEm`, `fimEm`/`fimAtendimentoEm`, `chamadas`) para manter compatibilidade com o frontend, que usa os nomes mais curtos oriundos do simulador local.

---

## 5. Máquina de Estados

Transições válidas validadas pelo backend no `PATCH /api/senhas/:id/status`:

| Estado Atual | Transições Permitidas |
|---|---|
| `EMITIDA` | → `AGUARDANDO` |
| `AGUARDANDO` | → `CHAMADA`, `DESCARTADA` |
| `CHAMADA` | → `CHAMADA_NOVAMENTE`, `EM_ATENDIMENTO` |
| `CHAMADA_NOVAMENTE` | → `EM_ATENDIMENTO`, `NAO_COMPARECEU` |
| `EM_ATENDIMENTO` | → `ATENDIDA` |
| `ATENDIDA` | (estado final) |
| `NAO_COMPARECEU` | (estado final) |
| `DESCARTADA` | (estado final) |

As rotas dedicadas (`/reservar`, `/chamar-novamente`, `/iniciar`, `/finalizar`, `/nao-compareceu`) já validam a transição internamente. O `PATCH /api/senhas/:id/status` também valida contra a máquina de estados.

---

## 6. Pontos de Integração com o Desenvolvedor 2

> **Status da integração (validado pelo Desenvolvedor 2 em 02/12/2026):**
> os módulos oficiais `estados.mjs`, `prioridade.mjs` e `expediente.mjs` estão
> integrados e são a **única fonte de verdade** das regras de negócio.

| Ponto | O que o Dev 1 fornece | O que o Dev 2 deve fornecer | Situação |
|---|---|---|---|
| `POST /api/senhas/reservar-proxima` | Aceita `tiposPrioritarios: string[]` para definir a ordem de busca | A ordem baseada em `prioridade.mjs` (RN04-RN08) | ✅ Resolvido: o parâmetro `tiposPrioritarios` do cliente é **ignorado**; a ordem é sempre determinada no servidor por `ordemDeBusca()` + `expediente_diario.ultimo_tipo_chamado` |
| Tabela `expediente_diario` | Schema com persistência de encerramento/reabertura | Lógica de horário e bloqueio (`expediente.mjs`) | ✅ Resolvido: `expediente_diario` é a fonte persistente do estado do expediente e da prioridade global |
| Transições de estado | Validação no repositório e service | Regras adicionais de `estados.mjs` | ✅ Resolvido: `podeTransitar()` oficial valida todas as transições; a cópia paralela (`FALLBACK_TRANSICOES`) foi removida |
| Controle global de prioridade | Campo `ultimoTipoChamado` pode ser persistido na tabela `expediente_diario` ou em memória | Alternância SP→SE/SG→SP conforme `prioridade.mjs` | ✅ Resolvido: persistido em `expediente_diario.ultimo_tipo_chamado`, atualizado na **mesma transação** da reserva (RN27, RNF14) |

### Comportamento do expediente nas rotas de chamada

Por RN19/RN29, **novas chamadas** (`/reservar-proxima`, `/reservar`,
`/atendimentos/chamar-proxima`) são bloqueadas com `409 EXPEDIENTE_ENCERRADO`
fora do horário de 07h às 17h (America/Recife) e após o encerramento manual
pelo gestor. Atendimentos **já chamados** ou **em andamento** podem ser
concluídos normalmente (RN20).

---

## 7. Decisões Alinhadas

> Estas decisões foram discutidas entre Backend (Dev 1), Regras (Dev 2) e Frontend (Dev 3) e **estão encerradas** a partir da v1.2.

1. **Rotas canônicas vs aliases:** ✅ Encerrado. O frontend passou a usar as rotas canônicas (`/api/senhas/painel`, `/api/senhas/fila`, `/api/senhas/reservar-proxima`, `/api/senhas/*` para transições) e as rotas de infraestrutura (`/api/guiches/*`, `/api/expediente/*`, `/api/usuarios/*`, `/api/auditoria`, `/api/relatorios/senhas`). Os aliases continuam disponíveis para compatibilidade, mas não são mais necessários.
2. **Perfil `GESTOR`/`ATENDENTE` vs `gestor`/`atendente`:** ✅ Encerrado. O backend persiste e retorna `gestor` e `atendente` em minúsculas; o frontend normaliza o perfil para maiúsculas ao gravar a sessão e exibe rótulos amigáveis ("Gestor", "Atendente") sem depender da caixa.
3. **Porta padrão:** ✅ Encerrado. Backend na porta `3001` (`backend/.env.example`) e `VITE_API_URL=http://localhost:3001/api` como padrão em `frontend/.env.example` e em `frontend/src/services/api.js`.
4. **Integração dos módulos de domínio (PR #6):** ✅ Encerrado. `domainAdapter.js` importa `estados.mjs`, `prioridade.mjs` e `expediente.mjs` **estaticamente** (fail-fast). Se algum módulo oficial faltar ou estiver com erro de sintaxe, o backend não sobe — não existe mais fallback para uma cópia paralela das regras. Verificado por `tests/integracao-dev2.test.js`.
5. **Validação em MySQL 8 real (concluída em 02/12/2026):** ✅ Encerrado. O MySQL Community Server **8.0.46** (RNF28) foi instalado e validado: `npm run db:init`, `npm run db:seed` e `npm run test:mysql` foram executados contra a instância real. As suítes `tests/mysql-integration.test.js` e `tests/mysql-concorrencia.test.js` usam credenciais **exclusivas de teste** (`DB_TEST_USER`, nunca `root` e sem privilégios sobre o banco principal), bancos descartáveis **distintos** entre si e estão protegidas contra `DROP DATABASE` acidental (ver `backend/tests/helpers/segurancaBanco.js` e `backend/.env.example`). A emissão de senhas revalida o encerramento manual dentro da transação que cria a senha, usando o mesmo lock de linha do encerramento (RN29).
   - **Requisito do servidor de teste (não do usuário de teste):** os dois cenários que provam *rollback real* criam um `TRIGGER` que aborta a transação no meio. Com o binary log ativo (padrão do MySQL 8.0), o MySQL só permite criar triggers a usuários com `SUPER` — e o usuário de teste, por segurança, **não** tem `SUPER`. No `my.ini` do servidor local de testes defina `log_bin_trust_function_creators=1` (ou `skip-log-bin`). Sem essa opção, esses dois cenários são marcados como `skipped` com o motivo explícito na saída — nunca como falha do código da aplicação.

---

## 8. Divergências de Formato Encontradas na Integração (03/12/2026)

O frontend foi integrado à API real (backend da `dev`, PR #9, MySQL 8.0.46) e todas as telas funcionaram. Durante a integração foi identificado que **nem todas as rotas aplicam os mapeadores de `backend/src/utils/mappers.js`** — `mapGuiche`, `mapUser` e `mapAuditEvent` existem, mas não são usados em alguns controladores. Como consequência, três famílias de respostas saem com os nomes de colunas do banco (`snake_case`) e `ativo` como `0/1`:

| Rota | Campos como chegam hoje | Formato previsto no contrato (seção 4) |
|---|---|---|
| `GET /api/guiches`, `POST/PUT /api/guiches`, `/ocupar`, `/liberar` | `atendente_atual_id`, `atendente_nome`, `atendente_login`, `criado_em`, `atualizado_em`, `ativo: 0/1` | `atendenteAtualId`, `atendenteNome`, `atendenteLogin`, `criadoEm`, `atualizadoEm`, `ativo: boolean` |
| `GET /api/usuarios` e derivados | `criado_em`, `atualizado_em`, `ativo: 0/1` | `criadoEm`, `atualizadoEm`, `ativo: boolean` |
| `GET /api/auditoria` | `usuario_id`, `usuario_login`, `usuario_nome`, `senha_id`, `senha_codigo`, `guiche_id`, `guiche_numero`, `ip_origem`, `criado_em` | `usuarioId`, `usuarioLogin`, `usuarioNome`, `senhaId`, `senhaCodigo`, `guicheId`, `guicheNumero`, `ipOrigem`, `criadoEm` |

**Como o frontend trata:** `frontend/src/services/api.js` possui normalizadores (`normalizarGuiche`, `normalizarUsuario`, `normalizarEventoAuditoria`) que aceitam os dois formatos, convertem `ativo` para booleano e acham o resumo da fila tanto em `contagem` quanto no nível raiz. Nenhuma tela depende do nome exato do campo.

**Encaminhamento:** a correção pertence ao backend (aplicar os mappers já existentes). Não foi alterada nesta entrega porque as regras de negócio, o schema e o código do Backend/Dev 2 estão fora do escopo do Desenvolvedor 3. Quando os mappers forem aplicados, o frontend continua funcionando sem mudanças.

**Observações menores:**
- As mensagens de erro de guichês e usuários no backend não usam acentuação ("Ja existe um guiche com este numero."). O frontend exibe o texto do servidor como recebido.
- `GET /api/senhas/fila` devolve a contagem em `dados.contagem` (não achatada); o frontend achata antes de usar.
