# nassauTickets — Frontend

Interface web do nassauTickets, desenvolvida em **React 19 + Vite 8**. A interface conversa com a API REST do backend (Node/Express + MySQL) e mantém um **modo simulação** para demonstração sem servidor.

## Como executar

```bash
cd frontend
npm ci
npm run dev
```

Acesse o endereço exibido no terminal (normalmente `http://localhost:5173`). Com o backend em execução na porta `3001`, o frontend já se conecta à API real.

Outros comandos:

| Comando | Descrição |
|---|---|
| `npm run build` | Gera a versão de produção em `dist/` |
| `npm run lint` | Executa o ESLint |
| `npm run preview` | Serve localmente a versão gerada pelo build |

## Configuração (`.env`)

Copie `.env.example` para `.env`:

| Variável | Descrição |
|---|---|
| `VITE_API_URL` | URL base da API REST. Exemplo: `http://localhost:3001/api`. **Se não for definida ou estiver vazia, o frontend funciona em modo simulação**, com os dados no `localStorage` do navegador e um aviso visível na interface. |
| `VITE_IGNORAR_EXPEDIENTE` | `true` libera chamadas fora do horário 7h–17h (somente para testes). |

O arquivo `.env` é ignorado pelo Git e não deve ser commitado.

### Conectando ao Backend Local

Para usar a API real:

1. Inicie o backend: `npm start` na pasta `backend/` (porta padrão: 3001).
2. Certifique-se de que o MySQL esteja em execução.
3. Defina `VITE_API_URL=http://localhost:3001/api` no arquivo `.env`.
4. Reinicie o frontend: `npm run dev` na pasta `frontend/`.

> **Nota:** O backend deve estar em execução para a API real funcionar. Se `VITE_API_URL` estiver ausente, o modo simulação é ativado automaticamente.

## Modo simulação

Sem `VITE_API_URL`, o arquivo `src/services/simulador.js` reproduz o contrato do backend (numeração `YYMMDD-PPSQ`, prioridade `SP → SE|SG → SP` reiniciada diariamente, máquina de estados, horário do expediente, bloqueio após o encerramento manual, guichês, usuários e auditoria). Os dados ficam no `localStorage`, então abra **Totem**, **Painel** e **Atendimento** em abas diferentes do mesmo navegador para ver a sincronização automática.

Usuários de teste do simulador:

| Usuário | Senha | Perfil |
|---|---|---|
| `atendente1` | `1234` | Atendente |
| `atendente2` | `1234` | Atendente |
| `gestor` | `admin123` | Gestor (acessa relatórios e cadastros, encerra e reabre o expediente) |

> No modo conectado à API, os usuários são os cadastrados no banco (o `npm run db:seed` do backend cria `gestor/gestor123`, `atendente1/atendente123` e `atendente2/atendente123`).

## Estrutura

```
src/
├── components/   # AvisoConexao, BadgeTipo, CartaoIndicador, Mensagem, Relogio, TabelaDados
├── hooks/        # useAtualizacaoAutomatica (polling) e useAnuncioVoz (RF14, Web Speech API)
├── pages/        # Home, EmissaoSenha (totem), PainelChamadas, Login, TerminalAtendimento, Relatorios, Cadastros
├── services/     # api.js (fetch + normalização de respostas) e simulador.js (backend simulado)
├── utils/        # formatacao.js (datas, durações, rótulos de tipos, estados e ações de auditoria)
├── App.jsx       # Navegação e controle de acesso por perfil
└── main.jsx
```

## Telas

| Tela | Acesso | Descrição |
|---|---|---|
| Início | Público | Apresentação e atalhos |
| Totem | Público (anônimo) | Emissão das senhas SP, SG e SE; bloqueado quando o expediente está fechado |
| Painel | Público | Exibe **apenas as 5 últimas senhas chamadas** (nunca a próxima), com destaque para a atual, indicação de “Última chamada” e **anúncio por voz** |
| Atendimento | Atendente / Gestor | Guichês vindos do banco (ocupar, trocar e liberar); Chamar próxima, Chamar novamente, Iniciar, Finalizar, Não compareceu; encerrar/reabrir expediente (gestor) |
| Relatórios | Gestor | Diário/mensal: resumo, por prioridade, detalhado, TM, auditoria (eventos reais com filtros e CSV) e desempenho; exportação CSV e impressão |
| Cadastros | Gestor | Usuários (criar, editar, ativar/desativar) e guichês (criar, editar, ativar/desativar). Não há exclusão física e nenhuma senha/hash é exibida |

## Áudio do painel (RF14)

O hook `useAnuncioVoz` usa a Web Speech API do navegador:

- anuncia número, tipo e guichê (ex.: “Senha 2 6 1 2 0 3 S P 0 0 1, prioritária, guichê 2”);
- na segunda chamada anuncia antes “Última chamada”;
- **não anuncia o histórico** ao abrir ou recarregar o painel;
- não repete o anúncio da mesma chamada nas atualizações seguintes (chave `id:quantidade de chamadas`);
- tem botão **Áudio ativado / Áudio desativado** e um teste de voz;
- se o navegador não tiver vozes em português, avisa que usará a voz padrão; se a síntese falhar, mostra o erro sem interromper a atualização do painel.

## Integração com a API

Todas as chamadas ficam em `src/services/api.js`. O módulo:

- usa `VITE_API_URL` (padrão `http://localhost:3001/api`) e desvia para o simulador quando a variável não existe;
- envia o JWT (`Authorization: Bearer <token>`) nas rotas protegidas e dispara o evento `nassau:sessao-expirada` em `401`, o que derruba a sessão na interface;
- normaliza as respostas: envelopes `{ sucesso, dados }`, aliases de senha (`numero`/`codigo`, `guiche`/`guicheNumero`) e campos `snake_case` devolvidos por guichês, usuários e auditoria;
- distingue falha de rede (`ehErroOffline`) de erro de regra, para exibir o aviso de conexão sem apagar os últimos dados válidos.

Rotas utilizadas (detalhes em [`docs/api-contract.md`](../docs/api-contract.md)):

| Método | Rota | Uso |
|---|---|---|
| POST | `/auth/login`, GET `/auth/me` | Login e validação da sessão |
| POST | `/senhas` | Totem |
| GET | `/senhas/painel?limit=5` | Painel de chamadas |
| GET | `/senhas/fila` | Resumo da fila e do expediente |
| POST | `/senhas/reservar-proxima` | Chamar próxima |
| POST | `/senhas/:id/chamar-novamente`, `/iniciar`, `/finalizar`, `/nao-compareceu` | Transições do atendimento |
| GET | `/guiches?ativos=true`, `/guiches/:id/atendimento-atual` | Terminal |
| POST | `/guiches/:id/ocupar`, `/guiches/:id/liberar` | Terminal |
| GET/POST/PUT | `/guiches`, `/guiches/:id` | Cadastro de guichês (gestor) |
| GET | `/expediente`, POST `/expediente/encerrar`, `/expediente/reabrir` | Expediente |
| GET/POST/PUT/PATCH | `/usuarios`, `/usuarios/:id`, `/usuarios/:id/status` | Cadastro de usuários (gestor) |
| GET | `/relatorios/senhas?periodo=&referencia=` | Relatórios |
| GET | `/auditoria?limite=&offset=&acao=&usuarioId=` | Aba Auditoria |

> O endpoint de auditoria não tem filtro de período nem total de registros; a tela pagina de 20 em 20 e filtra por ação e usuário.

## Verificações

```bash
npm ci
npm run lint
npm run build
```

Em 03/12/2026, com o backend e o MySQL 8.0.46 em execução, o frontend foi validado por um roteiro automatizado no navegador (Playwright/Chromium) com **50 de 50 verificações aprovadas** e, no modo simulação, **11 de 11**. Os cenários e as limitações estão em [`docs/requirements/status-funcionalidades.md`](../docs/requirements/status-funcionalidades.md).
