# Relatório de Execução dos Testes — nassauTickets

**Data de consolidação documental:** 03/12/2026  
**Escopo:** evidências já registradas nos documentos versionados em `dev` e situação da execução nesta entrega de documentação.

> **Limite desta consolidação:** este relatório não afirma que os comandos foram executados novamente durante a criação dos documentos. Os resultados abaixo são transcritos/resumidos de `docs/requirements/status-funcionalidades.md` e `docs/api-contract.md`. As saídas originais de terminal e os identificadores de execução não estão anexados a esses documentos; portanto, não são reproduzidos nem presumidos aqui.

## 1. Evidências já registradas no repositório

| Verificação | Situação registrada | Fonte / observação |
|---|---|---|
| Frontend `npm run lint` | **Passou**, conforme status publicado em 03/12/2026 | `docs/requirements/status-funcionalidades.md` |
| Frontend `npm run build` | **Passou**, conforme status publicado em 03/12/2026 | `docs/requirements/status-funcionalidades.md` |
| MySQL `npm run db:init` e `npm run db:seed` | **Executados com sucesso** em instância local MySQL Community Server 8.0.46, conforme status | `docs/requirements/status-funcionalidades.md` |
| Backend `npm run test:mysql` | **Validado anteriormente** pelo Desenvolvedor 2, conforme contrato da API; não reexecutado nesta entrega | `docs/api-contract.md`, seção 7 |
| Testes MySQL de concorrência e rollback | Dois cenários de rollback podem ser **ignorados** se o servidor não permitir criação de triggers sem configuração específica | `docs/api-contract.md`, seção 7 |
| Áudio do painel | Implementação e verificações automatizadas de chamada única/“Última chamada” registradas como testadas; reprodução audível não validada em ambiente headless | `docs/requirements/status-funcionalidades.md` |
| Cadastros de usuários e guichês | Testes contra API real registrados para criar, editar, ativar/desativar, duplicidade e limite de um gestor ativo | `docs/requirements/status-funcionalidades.md` |
| API/backend em geral | Implementação registrada; este ciclo não apresenta uma saída consolidada de `npm test` | Não declarar aprovação global sem executar a suíte |

## 2. Execução nesta entrega documental

| Item | Resultado |
|---|---|
| Leitura de scripts e testes existentes | Revisão estática dos scripts declarados em `backend/package.json` e `frontend/package.json` |
| Execução de `npm test` | Não executado nesta entrega |
| Execução de `test:estados`, `test:prioridade`, `test:expediente` e `test:dev2` | Não executados nesta entrega |
| Execução de `test:mysql` | Não executado nesta entrega |
| Execução de `lint` e `build` | Não executados novamente nesta entrega |
| Testes manuais em navegador | Não executados nesta entrega |

## 3. Observação importante sobre MySQL

O contrato da API registra que a validação anterior utilizou MySQL Community Server **8.0.46**, `npm run db:init`, `npm run db:seed` e `npm run test:mysql`. As suítes de integração e concorrência usam usuários e bancos exclusivos de teste, separados entre si, e verificam proteções contra operações destrutivas no banco principal.

Para os cenários que criam triggers e validam rollback real, o servidor de teste precisa de `log_bin_trust_function_creators=1` ou `skip-log-bin`. Sem essa configuração, os cenários correspondentes são marcados como `skipped` com justificativa; isso não deve ser registrado como falha do código.

## 4. Pendências para um relatório reproduzível

Para transformar os registros anteriores em evidência de execução reproduzível, anexar:
1. Saída original dos comandos e data/hora de cada execução.
2. Versões de Node.js, npm e MySQL usadas.
3. Branch e hash do commit testado.
4. Quantidade de testes aprovados, falhos e ignorados, conforme saída real.
5. Para testes MySQL, confirmação de que foram usados os bancos exclusivos de teste e a configuração do servidor necessária aos testes de rollback.

Até que esses dados sejam anexados, as verificações citadas na seção 1 permanecem **resultados previamente registrados no projeto**, e não uma nova execução certificada por este relatório.
