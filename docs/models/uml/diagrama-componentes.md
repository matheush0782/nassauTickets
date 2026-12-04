# UML — Diagrama de Componentes

Visão lógica baseada na estrutura de pastas e nos pontos de integração presentes no repositório.

```mermaid
flowchart TB
    subgraph Browser["Navegador"]
        UI["Frontend React 19 / Vite 8"]
        Pages["Páginas e componentes"]
        ApiClient["Serviço HTTP / normalização"]
        Simulator["Simulador local (fallback)"]
        UI --> Pages
        Pages --> ApiClient
        Pages -. sem API configurada .-> Simulator
    end
    subgraph Server["Backend Node.js 22 / Express 4"]
        Routes["Rotas REST"]
        Middleware["Middlewares: JWT, perfis e erros"]
        Controllers["Controllers"]
        Services["Services"]
        Domain["Domínio: estados, prioridade, expediente"]
        Repositories["Repositories"]
        Routes --> Middleware
        Routes --> Controllers
        Controllers --> Services
        Services --> Domain
        Services --> Repositories
    end
    DB[("MySQL 8")]
    ApiClient -->|"HTTP / JSON"| Routes
    Repositories --> DB
```

## Responsabilidades
- **Frontend:** apresentação, navegação, chamadas à API e modo simulação.
- **Rotas e middlewares:** exposição dos endpoints e autenticação/autorização.
- **Controllers:** adaptação HTTP entre requisição e resposta.
- **Services:** orquestração dos casos de uso.
- **Domínio:** fonte oficial das regras de estados, prioridade e expediente.
- **Repositories:** leitura e gravação no MySQL.
