# nassauTickets — Sistema de Controle de Atendimento

Sistema web para organizar o atendimento presencial de um laboratório de análises clínicas por meio da emissão de senhas, gerenciamento de filas, chamadas em guichês e acompanhamento de indicadores.

## Objetivo

Reduzir a desorganização da fila e apoiar os atendentes no fluxo de atendimento, com prioridade configurável por tipo de senha, registro das etapas e histórico para auditoria e relatórios.

## Funcionalidades

- Emissão anônima de senhas no totem: **SP** (Prioritária), **SG** (Geral) e **SE** (Retirada de Exames).
- Numeração no formato `YYMMDD-PPSQ`, com sequência diária por tipo.
- Login de atendentes e controle de acesso por perfil (**atendente** e **gestor**).
- Seleção, ocupação e liberação de guichês.
- Chamada da próxima senha, rechamada, início e finalização do atendimento e registro de não comparecimento.
- Priorização e alternância de chamadas: SP → SE/SG → SP, com preferência de SE sobre SG e ordem FIFO dentro de cada tipo.
- Painel público com as cinco últimas chamadas, atualização automática e anúncio por voz.
- Controle de expediente das 7h às 17h, encerramento/reabertura manual pelo gestor e descarte das senhas que permanecerem na fila no encerramento.
- Relatórios diários e mensais, por tipo, detalhados, de tempo médio, auditoria e desempenho.
- Cadastros administrativos de atendentes e guichês, com ativação/desativação.

Consulte [requisitos](docs/requirements/requisitos.md), [regras de negócio](docs/requirements/regras-de-negocio.md), [casos de uso](docs/requirements/casos-de-uso.md) e [status das funcionalidades](docs/requirements/status-funcionalidades.md) para detalhes e ressalvas de implementação.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Frontend | React 19, Vite 8, JavaScript, HTML e CSS |
| Backend | Node.js 22 ou superior, Express 4 |
| Persistência | MySQL 8, driver `mysql2` |
| Autenticação | JWT e hash de senhas com bcrypt |
| Qualidade | Node.js Test Runner e ESLint |
| Versionamento | Git e GitHub |

As versões e dependências efetivas estão declaradas em `frontend/package.json` e `backend/package.json`.

## Arquitetura

A aplicação é organizada em dois projetos:

- **Frontend (`frontend/`)**: interface React com páginas para início, totem, painel, login, terminal de atendimento, relatórios e cadastros. O acesso à API fica em `src/services/api.js`; há um simulador local para demonstração sem API.
- **Backend (`backend/`)**: API REST em Express. As rotas encaminham requisições para controllers, services e repositories. Os módulos `src/domain/` concentram a máquina de estados, a prioridade da fila e as regras de expediente.
- **Banco MySQL**: persistência de usuários, guichês, senhas, auditoria e expediente diário, definida em `backend/database/schema.sql`.

Fluxo simplificado:

```text
Navegador (React/Vite)
        |
        | HTTP / JSON + JWT nas rotas protegidas
        v
API REST (Node.js / Express)
        |
        +--> Rotas e middlewares
        +--> Controllers
        +--> Services <--> Regras de domínio
        +--> Repositories
                    |
                    v
                MySQL 8
```

Contrato e endpoints: [docs/api-contract.md](docs/api-contract.md).

## Estrutura do repositório

```text
backend/
  database/             # schema, seed e migrations
  src/
    config/             # ambiente e conexão
    controllers/        # camada HTTP
    domain/             # estados, prioridade e expediente
    middlewares/        # autenticação e erros
    repositories/       # persistência MySQL
    routes/             # endpoints REST
    services/           # regras de aplicação
  tests/                # testes automatizados
frontend/
  src/
    components/         # componentes reutilizáveis
    hooks/              # atualização automática e áudio
    pages/              # telas
    services/           # API e simulador
    utils/              # formatação
docs/
  mer/                  # modelo entidade-relacionamento
  models/uml/           # diagramas UML
  requirements/         # requisitos e regras
  tests/                # plano e relatórios de testes
```

## Pré-requisitos

- Git.
- Node.js **22 ou superior** e npm.
- MySQL **8.0** (necessário para executar o backend integrado).
- Navegador atualizado.

## Instalação e execução

### 1. Clonar o projeto

```bash
git clone https://github.com/matheush0782/nassauTickets.git
cd nassauTickets
```

### 2. Configurar o banco e o backend

Crie um banco MySQL e um usuário de aplicação com permissões apenas sobre esse banco. O schema cria/usa o banco `nassau_tickets`; ajuste a configuração conforme seu ambiente.

```bash
cd backend
npm ci
```

Copie `.env.example` para `.env` e preencha as variáveis locais necessárias, principalmente `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` e `JWT_SECRET`. Não compartilhe nem versione o arquivo `.env`.

No terminal MySQL, execute o schema e os dados iniciais, ou use os scripts do projeto:

```bash
npm run db:init
npm run db:seed
```

Inicie a API:

```bash
npm start
```

Por padrão, a API utiliza a porta **3001**. A verificação de saúde fica em `http://localhost:3001/api/health`.

### 3. Configurar e iniciar o frontend

Em outro terminal, a partir da raiz do repositório:

```bash
cd frontend
npm ci
```

Copie `.env.example` para `.env` e configure `VITE_API_URL=http://localhost:3001/api` para conectar à API real. Sem essa variável, o frontend utiliza o modo de simulação local.

```bash
npm run dev
```

Abra o endereço informado pelo Vite (normalmente `http://localhost:5173`).

### 4. Comandos úteis

Backend (executar dentro de `backend/`):

| Comando | Finalidade |
|---|---|
| `npm start` | Inicia a API |
| `npm run dev` | Inicia a API com reinicialização ao alterar arquivos |
| `npm test` | Executa a suíte padrão |
| `npm run test:estados` | Testa a máquina de estados |
| `npm run test:prioridade` | Testa a seleção e alternância da fila |
| `npm run test:expediente` | Testa horário e encerramento do expediente |
| `npm run test:dev2` | Executa testes de regras e integração |
| `npm run test:mysql` | Executa testes de integração/concor­rência com MySQL de teste isolado |
| `npm run db:init` / `npm run db:seed` | Inicializa schema e dados de demonstração |

Frontend (executar dentro de `frontend/`):

| Comando | Finalidade |
|---|---|
| `npm run lint` | Executa ESLint |
| `npm run build` | Gera a versão de produção em `dist/` |
| `npm run preview` | Pré-visualiza a versão de produção |

**Atenção aos testes MySQL:** não use o banco principal nem o usuário `root`. As suítes exigem usuário exclusivo de teste e bancos descartáveis com sufixo `_test`; consulte os comentários de segurança em `backend/.env.example` e `backend/tests/helpers/segurancaBanco.js`. Dois cenários de rollback podem ser marcados como ignorados se o servidor MySQL não estiver configurado com `log_bin_trust_function_creators=1` ou `skip-log-bin`.

## Documentação

- [Requisitos funcionais e não funcionais](docs/requirements/requisitos.md)
- [Regras de negócio](docs/requirements/regras-de-negocio.md)
- [Casos de uso](docs/requirements/casos-de-uso.md)
- [Contrato da API](docs/api-contract.md)
- [Modelo entidade-relacionamento (MER)](docs/mer/mer.md)
- [Diagramas UML](docs/models/uml/)
- [Plano de testes](docs/tests/plano-de-testes.md)
- [Relatório de execução dos testes](docs/tests/relatorio-execucao.md)
- [Mockups das telas](docs/mockups/README.md)

## Integrantes

| Integrante | Responsabilidade registrada no projeto |
|---|---|
| Matheus Henrique | Scrum Master |
| Matheus Kastberg | Desenvolvedor |
| Samuel Nikolas | Documentador e Desenvolvedor |
| Vagner Henrique | Desenvolvedor |
| Mario Adriano | Testador e Documentador |

## Segurança e configuração

Credenciais, tokens e arquivos `.env` são locais e não devem ser publicados. Os exemplos de configuração estão em `.env.example`; substitua valores de demonstração por segredos próprios antes de executar em ambiente real. O projeto não deve ser exposto à internet sem configuração adequada de HTTPS, CORS, credenciais e permissões do banco.
