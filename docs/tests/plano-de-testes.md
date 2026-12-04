# Plano de Testes — nassauTickets

## 1. Objetivo e escopo

Definir a verificação do sistema de controle de atendimento, cobrindo regras de negócio, API, persistência MySQL e interface React. O plano utiliza os testes e scripts já existentes no repositório; não altera código de produção.

**Fora do escopo:** modificar frontend, backend, schema, migrations ou regras de negócio durante a atividade de documentação.

## 2. Ambiente

- Node.js 22 ou superior e npm.
- Backend: dependências de `backend/package-lock.json`.
- Frontend: dependências de `frontend/package-lock.json`.
- MySQL 8.0 para integração real.
- Navegador atualizado para validações manuais de interface e áudio.

Para testes MySQL, usar exclusivamente `DB_TEST_USER` e bancos separados `DB_TEST_NAME` / `DB_TEST_CONCORRENCIA_NAME`, ambos destinados a testes e distintos do banco principal. Nunca usar `root` ou as credenciais da aplicação. Ver `backend/.env.example` e `backend/tests/helpers/segurancaBanco.js`.

## 3. Estratégia e comandos

Executar cada comando no diretório indicado. Registrar data, versão do Node/npm/MySQL, branch e commit, comando completo, resultado (passou/falhou/ignorado) e saída original.

### Backend (diretório `backend/`)

| Comando | Cobertura principal |
|---|---|
| `npm test` | API, autenticação/segurança da fila, compatibilidade do expediente, integração Dev 2 e proteção do banco |
| `npm run test:estados` | Estados válidos, transições permitidas/proibidas, estados finais e ocupação do guichê |
| `npm run test:prioridade` | Ordem SP/SE/SG, alternância, FIFO, filas vazias e virada do dia |
| `npm run test:expediente` | Limites 06:59/07:00/16:59/17:00, encerramento, reabertura e conclusão após 17h |
| `npm run test:dev2` | Integração das regras de estados, prioridade, expediente e backend |
| `npm run test:mysql` | Integração real e concorrência em bancos de teste isolados |

### Frontend (diretório `frontend/`)

| Comando | Cobertura principal |
|---|---|
| `npm run lint` | Regras estáticas ESLint |
| `npm run build` | Compilação de produção do React/Vite |

### Validação funcional manual

1. Abrir o totem e emitir pelo menos uma senha de cada tipo (SP, SE e SG).
2. Confirmar a numeração e a ordem de prioridade no terminal.
3. Ocupar um guichê, chamar senha, rechamar e testar os fluxos de iniciar/finalizar e não comparecimento.
4. Confirmar que o painel mostra somente as cinco últimas chamadas, atualiza automaticamente e não antecipa a próxima senha.
5. Verificar login, permissões de atendente/gestor, cadastros e relatórios.
6. Verificar expediente dentro/fora do horário e encerramento/reabertura pelo gestor.
7. Verificar aviso de indisponibilidade e comportamento do áudio em navegador com suporte à Web Speech API.

## 4. Matriz de cenários

| ID | Cenário | Resultado esperado |
|---|---|---|
| T01 | Emitir SP, SG e SE | Senha válida e estado inicial na fila |
| T02 | Emitir sequências no mesmo dia | Código `YYMMDD-PPSQ`, sequência independente por tipo |
| T03 | Fila contém os três tipos no início do dia | SP primeiro; depois SE antes de SG quando disponíveis |
| T04 | Alternância e FIFO | Alternar SP com SE/SG; preservar ordem de emissão no mesmo tipo |
| T05 | Rechamar senha | Uma segunda chamada; não permitir terceira |
| T06 | Cliente não comparece | Após segunda chamada, estado `NAO_COMPARECEU` |
| T07 | Ciclo de atendimento | `CHAMADA` → `EM_ATENDIMENTO` → `ATENDIDA` |
| T08 | Encerrar expediente | Bloquear novas emissões/chamadas e descartar fila pendente |
| T09 | Concluir atendimento após 17h | Permitir finalizar atendimento já iniciado |
| T10 | Encerramento manual e reabertura | Bloquear novas operações até reabrir; reabertura respeita horário oficial |
| T11 | Chamadas concorrentes | Uma senha reservada por apenas um guichê |
| T12 | Acesso por perfil | Rotas administrativas restritas ao gestor |
| T13 | Painel | Exibir até cinco últimas chamadas, sem próxima senha |
| T14 | Relatórios | Dados por período/tipo, TM, auditoria e desempenho coerentes |
| T15 | Segurança de banco de teste | Rejeitar root, banco principal, bancos reservados e nomes sem marcador `_test` |
| T16 | Frontend | Lint e build concluídos sem erros |

## 5. Critérios de conclusão

- Todos os comandos aplicáveis executados e com saída preservada.
- Falhas e testes ignorados documentados com motivo, sem serem contabilizados como sucesso.
- Testes MySQL executados apenas em bancos descartáveis e com usuário exclusivo.
- Cenários manuais acompanhados de evidência identificável (captura, log ou registro).
- Nenhum resultado deve ser declarado sem execução ou evidência verificável.
