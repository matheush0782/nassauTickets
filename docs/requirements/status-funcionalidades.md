# Status das Funcionalidades — nassauTickets

Documento mantido pelo **Documentador 2** e atualizado a cada entrega, para manter a documentação sincronizada com o sistema.

**Última atualização:** 03/12/2026, após a integração do frontend com a API real (PR #9 já integrado à `dev`) e a entrega do Desenvolvedor 3 / Documentador 2 (Samuel Nikolas) na branch `feature/dev3-samuel-integracao`.

Legenda: ✅ Implementado e testado · 🟢 Implementado (não testado neste ciclo) · 🟡 Parcial · ⬜ Pendente · ➖ Não se aplica

## Resumo do estado real

| Camada | Situação |
|---|---|
| Frontend (React 19 + Vite 8, em `frontend/`) | ✅ Funcional e **conectado à API real**. `npm run lint` e `npm run build` passam sem erros (03/12/2026). |
| Backend / API REST (`backend/`) | 🟢 Implementado pelo Desenvolvedor 1 e pelo Desenvolvedor 2 (Express 4 + MySQL2 + JWT), com regras de domínio oficiais (`estados.mjs`, `prioridade.mjs`, `expediente.mjs`). Integrado à `dev` pelo PR #9. |
| Banco de dados MySQL | ✅ MySQL Community Server 8.0.46 (RNF28). `npm run db:init` e `npm run db:seed` executados com sucesso em instância local (03/12/2026). As suítes `test:mysql` e `test:mysql:concorrencia` do backend foram validadas pelo Desenvolvedor 2 (ver `docs/api-contract.md`, seção 7) e **não** foram reexecutadas nesta entrega. |
| Integração frontend ↔ backend | ✅ Concluída nesta entrega: todas as telas consomem a API real (`VITE_API_URL=http://localhost:3001/api`) e o modo simulação foi preservado para quando a variável não está definida. |
| Áudio do painel (RF14) | ✅ Implementado e testado no navegador (verificações automatizadas de chamada única, sem repetição e com "Última chamada"). A reprodução sonora não é audível em ambiente headless — ver "Cenários não validados". |
| Cadastros de usuários e guichês (RF24) | ✅ Implementado no frontend e testado contra a API real (criar, editar, ativar/desativar, duplicidade e limite de um gestor ativo). |

> O sistema opera de duas formas: **conectado à API** (padrão, dados compartilhados no MySQL) ou em **modo simulação** (sem `VITE_API_URL`, dados no `localStorage`, com aviso visível na interface). O modo simulação é mantido apenas para demonstração local.

## Frontend

| Funcionalidade | Requisito | Status | Observação |
|---|---|---|---|
| Estrutura React (components, pages, services, hooks, utils) | RNF29 | ✅ | `frontend/src` |
| Arquivos de inicialização do Vite/React em `frontend/` | — | ✅ | `index.html`, `package.json`, `vite.config.js`, `eslint.config.js`, `src/main.jsx`, `src/index.css` |
| Totem de emissão de senhas SP, SG e SE | RF01–RF03 | ✅ | Bloqueado quando o expediente está fechado (horário ou encerramento manual) |
| Numeração YYMMDD-PPSQ com sequência diária por tipo | RF02 / RN03 | ✅ | Sequência controlada pelo backend |
| Painel com as 5 últimas chamadas, sem exibir a próxima | RF12 | ✅ | `GET /api/senhas/painel?limit=5` |
| Indicação "Última chamada" no painel | RF08 | ✅ | Badge na chamada atual e no histórico |
| Atualização automática do painel, terminal e totem | RF13 | ✅ | Consulta a cada 2–5 s; sincronização entre abas só no modo simulação |
| Aviso de falha de comunicação com o servidor | RNF07 | ✅ | `AvisoConexao.jsx`; os últimos dados válidos permanecem na tela |
| Login do atendente e do gestor | RF05 | ✅ | `POST /api/auth/login` com JWT; sessão validada na abertura (`GET /api/auth/me`) e logout em sessão expirada |
| Terminal do atendente (chamar, rechamar, iniciar, finalizar, não compareceu) | RF06–RF11 | ✅ | `POST /api/senhas/reservar-proxima` e rotas de transição |
| **Guichês vindos do banco (sem lista fixa)** | RF06 / RF24 | ✅ | `GET /api/guiches?ativos=true`; ocupação (`/ocupar`), liberação (`/liberar`), troca de guichê, bloqueio de guichê ocupado por outro atendente e leitura do atendimento atual (`/atendimento-atual`) |
| Prioridade SP → SE \| SG → SP | RN04–RN08 | ✅ | Decidida exclusivamente no backend |
| Reinício diário da prioridade das filas | RN28 | ✅ | Persistido em `expediente_diario.ultimo_tipo_chamado` |
| Horário de expediente (7h às 17h) | RF15 / RN19 | ✅ | Validado no servidor (America/Recife) |
| Encerramento manual do expediente | RF15 / RN21 / RN29 | ✅ | Gestor encerra/reabre; emissões e novas chamadas bloqueadas com `409 EXPEDIENTE_ENCERRADO` |
| Relatórios diário/mensal (resumo, prioridade, detalhado, TM, auditoria, desempenho) | RF16–RF21 | ✅ | `GET /api/relatorios/senhas` |
| Exportação CSV e impressão | RF22 | ✅ | |
| Controle de acesso por perfil na interface | RF23 | ✅ | Atendente não vê Relatórios nem Cadastros; o backend também valida o perfil |
| **Áudio na chamada e na rechamada** | RF14 | ✅ | `useAnuncioVoz` (Web Speech API): anuncia número, tipo e guichê; "Última chamada" na segunda chamada; não anuncia histórico ao carregar; não repete; botão ativar/desativar; aviso quando o navegador não suporta; falha de áudio não interrompe o painel |
| **Cadastros de usuários e guichês** | RF24 | ✅ | Tela `Cadastros` (somente gestor), abas Usuários e Guichês; sem exclusão física (apenas desativar); hash de senha nunca é exibido |

## Backend e regras no servidor

| Funcionalidade | Requisito | Status | Responsável |
|---|---|---|---|
| API REST seguindo o contrato de `docs/api-contract.md` | — | 🟢 | Desenvolvedor 1 |
| Banco de dados MySQL 8.0 | RNF28 | ✅ | Desenvolvedor 1 |
| Autenticação com hash de senha e token | RNF01–RNF03 | 🟢 | Desenvolvedor 1 |
| Prioridade, máquina de estados, reinício diário e expediente no servidor | RN04–RN29 | ✅ | Desenvolvedor 2 (módulos `estados.mjs`, `prioridade.mjs`, `expediente.mjs`) |
| Tratamento de concorrência entre guichês | RNF14–RNF16 | ✅ | Desenvolvedor 2 (transações e lock de linha; validado em MySQL 8.0.46) |
| Rotas de guichês e usuários (CRUD administrativo) | RF24 | 🟢 | Desenvolvedor 1 |

> Divergências encontradas na integração (documentadas, sem alteração do backend): `GET /api/guiches`, `GET /api/usuarios` e `GET /api/auditoria` devolvem alguns campos em `snake_case` (os mapeadores `mapGuiche`, `mapUser` e `mapAuditEvent` existem em `backend/src/utils/mappers.js`, mas não são usados). O frontend normaliza os dois formatos em `frontend/src/services/api.js` — ver `docs/api-contract.md`, seção 8.

## Documentação

| Artefato | Responsável | Status |
|---|---|---|
| Requisitos funcionais e não funcionais (`requisitos.md`) | Documentador 2 | ✅ |
| Regras de negócio (`regras-de-negocio.md`) | Documentador 2 | ✅ (v1.1 com RN28 e RN29) |
| Casos de uso (`casos-de-uso.md`) | Documentador 2 | ✅ |
| Mockups das telas (`docs/mockups`) | Documentador 2 | ✅ |
| Identidade visual (`docs/branding`) | Documentador 2 | ✅ |
| Contrato da API (`docs/api-contract.md`) | Desenvolvedor 3 / Documentador 2 | ✅ (v1.2, 03/12/2026) |
| README do frontend (`frontend/README.md`) | Desenvolvedor 3 / Documentador 2 | ✅ (03/12/2026: porta 3001, novas telas, áudio e modo simulação) |
| Status das funcionalidades (este documento) | Documentador 2 | ✅ (03/12/2026) |
| README principal, arquitetura e instalação | Documentador 1 | 🟡 O README da raiz ainda descreve um sistema de ingressos e eventos, não o controle de atendimento |
| Diagramas UML (`docs/models/uml`) | Documentador 1 | ⬜ |
| MER (`docs/mer`) | Documentador 1 | ⬜ |
| Plano e relatório de testes | Testador | 🟡 Existe o relatório do painel de chamadas |

## Repositório

| Item | Status | Observação |
|---|---|---|
| Estrutura obrigatória (`backend/`, `docs/…`, `frontend/`, `.gitignore`, `LICENSE`, `README.md`) | ✅ | |
| Branches `main` e `dev` com merge da `dev` para a `main` | 🟡 | PRs #8, #9 e #10 integrados à `dev`; falta o merge final para a `main` |
| Vídeo de apresentação (até 1 minuto) na raiz | ⬜ | Equipe |

## Verificações executadas em 03/12/2026

Ambiente: MySQL Community Server 8.0.46 local, backend `npm start` na porta 3001 e frontend Vite na porta 5173 com `VITE_API_URL=http://localhost:3001/api`.

Comandos executados em `frontend/`: `npm ci`, `npm run lint` e `npm run build`, todos sem erros.

### Integração com a API real (backend + MySQL)

Roteiro automatizado no navegador (Playwright/Chromium) contra o backend real: **50 de 50 verificações aprovadas**.

| Cenário | Resultado |
|---|---|
| Totem emite SP, SG e SE (formato YYMMDD-PPSQ e sequência por tipo) | ✅ |
| Painel inicia sem chamadas e exibe "Nenhuma senha chamada ainda" | ✅ |
| Login e controle de acesso (atendente sem Relatórios/Cadastros; gestor com acesso) | ✅ |
| Terminal lista os guichês do banco e permite ocupar, trocar e liberar | ✅ |
| Guichê ocupado por outro atendente é bloqueado com mensagem | ✅ |
| Chamar próxima, chamar novamente ("Última chamada") e registrar não comparecimento | ✅ |
| Iniciar e finalizar atendimento liberam o guichê | ✅ |
| Áudio: nenhum anúncio ao abrir o painel; um anúncio por chamada; "Última chamada" na rechamada; sem repetição na atualização seguinte | ✅ |
| Relatórios diário e mensal calculam emissões e atendimentos | ✅ |
| Auditoria lista eventos reais com paginação, filtro por ação e exportação CSV | ✅ |
| Cadastro de usuário: criar, editar, desativar e login duplicado bloqueado | ✅ |
| Backend impede um segundo gestor ativo (regra exibida na tela) | ✅ |
| Cadastro de guichê: criar, editar, desativar e número duplicado bloqueado | ✅ |
| Gestor encerra o expediente; totem bloqueado; gestor reabre e o totem volta a emitir | ✅ |
| Falha de comunicação exibe o aviso e mantém os últimos dados válidos; aviso desaparece quando a API retorna | ✅ |
| Nenhum erro de JavaScript durante o roteiro | ✅ |

### Modo simulação (sem `VITE_API_URL`)

Roteiro rápido no navegador: **11 de 11 verificações aprovadas** — aviso de modo simulação, emissão no totem, painel sem chamadas com controle de áudio, guichês do simulador, chamada da senha, painel exibindo a chamada, cadastro de usuários e guichês no simulador, auditoria simulada e ausência de erros de JavaScript.

## Cenários não validados nesta entrega

| Cenário | Motivo |
|---|---|
| Reprodução sonora real do anúncio (RF14) | O navegador do ambiente de testes (headless) não possui vozes instaladas; foram validados o texto do anúncio, o disparo único por chamada, o "Última chamada" e o aviso de voz indisponível. A audição em si deve ser confirmada num navegador comum. |
| Acessibilidade com leitor de tela real (NVDA/VoiceOver) | Validados apenas contraste, foco visível, rótulos e `aria-live` por inspeção e DOM. |
| Navegadores diferentes de Chromium | Não testado em Firefox/Safari (a Web Speech API tem suporte variado). |
| Uso simultâneo em vários computadores com atendentes reais | Concorrência coberta pelas suítes MySQL do backend; a integração foi testada em abas/contextos do mesmo ambiente. |
| Relatório mensal com histórico de outros meses | Só existem dados do dia da execução no banco local. |
| Desempenho e carga (RNF de tempo de resposta sob volume) | Não executado. |
| Suítes `test:mysql` do backend | Não reexecutadas nesta entrega (fora do escopo do Dev 3); resultados registrados pelo Desenvolvedor 2 no contrato. |
