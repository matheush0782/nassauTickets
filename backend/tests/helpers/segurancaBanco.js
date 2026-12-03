/**
 * Protecoes contra operacoes destrutivas em bancos MySQL durante os testes.
 *
 * A suite `tests/mysql-integration.test.js` cria e remove um banco isolado a
 * cada execucao. Sem protecao, um erro de configuracao (por exemplo,
 * `DB_TEST_NAME=nassau_tickets`) faria o `DROP DATABASE` apagar o banco real
 * da aplicacao.
 *
 * Este modulo centraliza a validacao e DEVE ser usado antes de qualquer
 * `DROP DATABASE`. Ele aplica as seguintes protecoes:
 *
 *  1. O nome do banco precisa usar apenas `[a-z0-9_]`.
 *  2. O nome precisa conter o marcador `_test` (banco descartavel).
 *  3. O nome nao pode ser igual ao banco principal da aplicacao (`DB_NAME`).
 *  4. O nome nao pode pertencer a lista de bancos reservados do MySQL
 *     (`mysql`, `information_schema`, `performance_schema`, `sys`).
 *  5. O nome nao pode conter crases ou outros caracteres que permitam
 *     injecao de SQL no `DROP DATABASE`.
 *  6. As credenciais usadas pelas suites devem ser EXCLUSIVAS de teste
 *     (`DB_TEST_USER`): o usuario `root` e o usuario da aplicacao (`DB_USER`)
 *     sao recusados, porque ambos podem alcancar o banco principal.
 *  7. As duas suites MySQL (integracao e concorrencia) NAO podem usar o
 *     mesmo banco, nem por erro de configuracao.
 *  8. O usuario de teste nao pode ter privilegios globais (`ON *.*`) nem
 *     privilegios sobre o banco principal da aplicacao (verificado em
 *     tempo de execucao com `SHOW GRANTS FOR CURRENT_USER()`).
 *
 * A validacao acontece ANTES de qualquer comando destrutivo.
 */

/** Bancos reservados do MySQL / da aplicacao que nunca podem ser descartados. */
export const NOMES_RESERVADOS = Object.freeze([
  'nassau_tickets',
  'mysql',
  'information_schema',
  'performance_schema',
  'sys',
])

/** Nome padrao do banco exclusivo de testes. */
export const NOME_BANCO_TESTE_PADRAO = 'nassau_tickets_test'

/** Nome padrao do banco exclusivo da suite de concorrencia. */
export const NOME_BANCO_CONCORRENCIA_PADRAO = 'nassau_tickets_test_concorrencia'

/** Nome padrao do banco principal da aplicacao. */
export const NOME_BANCO_PRINCIPAL_PADRAO = 'nassau_tickets'

/** Sufixo obrigatorio que marca um banco como descartavel/exclusivo de teste. */
export const SUFIXO_BANCO_TESTE = '_test'

/** Usuario root: nunca pode ser usado para executar as suites MySQL. */
export const USUARIO_ROOT = 'root'

/**
 * Marcador que identifica um banco como exclusivo de teste.
 * Aceita `nassau_tickets_test` e `nassau_tickets_test_concorrencia`, mas
 * rejeita `nassau_tickets`, `nassau_tickets_staging` e `teste`.
 */
const PADRAO_MARCADOR_TESTE = /(^|_)test(_|$)/

const PADRAO_IDENTIFICADOR = /^[a-z0-9_]+$/

/**
 * Valida se o nome informado pode ser usado como banco de teste descartavel.
 *
 * @param {string} nome - Nome do banco de teste.
 * @param {Object} [opcoes]
 * @param {string|null} [opcoes.bancoPrincipal] - Banco principal da aplicacao
 *   (padrao: `nassau_tickets` ou o valor de `DB_NAME`).
 * @returns {string} O nome normalizado (minusculo, sem espacos nas bordas).
 * @throws {Error} Se o nome violar qualquer das protecoes.
 */
export function validarNomeBancoDeTeste(nome, { bancoPrincipal = null } = {}) {
  if (typeof nome !== 'string' || nome.trim() === '') {
    throw new Error(
      '[seguranca-banco] O nome do banco de teste e obrigatorio (use DB_TEST_NAME).',
    )
  }

  const normalizado = nome.trim()

  if (!PADRAO_IDENTIFICADOR.test(normalizado)) {
    throw new Error(
      `[seguranca-banco] Nome de banco invalido: "${normalizado}". ` +
      'Use apenas letras minusculas, numeros e underscore.',
    )
  }

  if (normalizado.length > 64) {
    throw new Error(
      `[seguranca-banco] Nome de banco invalido: "${normalizado}" excede 64 caracteres.`,
    )
  }

  const principal = String(bancoPrincipal || NOME_BANCO_PRINCIPAL_PADRAO)
    .trim()
    .toLowerCase()

  if (normalizado === principal) {
    throw new Error(
      `[seguranca-banco] O banco "${normalizado}" e o banco principal da aplicacao. ` +
      'Um banco de teste deve ser exclusivo e nunca pode ser descartado.',
    )
  }

  if (NOMES_RESERVADOS.includes(normalizado)) {
    throw new Error(
      `[seguranca-banco] O banco "${normalizado}" e um banco reservado do MySQL ` +
      'e nunca pode ser descartado.',
    )
  }

  if (!PADRAO_MARCADOR_TESTE.test(normalizado)) {
    throw new Error(
      `[seguranca-banco] O banco "${normalizado}" nao contem o marcador "${SUFIXO_BANCO_TESTE}". ` +
      'Somente bancos exclusivamente de teste (ex.: "nassau_tickets_test") podem ser descartados.',
    )
  }

  return normalizado
}

/**
 * Resolve e valida o nome do banco de testes a partir das variaveis de ambiente.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {string} Nome validado do banco de teste.
 * @throws {Error} Se o nome configurado violar as protecoes.
 */
export function resolverNomeBancoDeTeste(env = process.env) {
  const nome = env.DB_TEST_NAME || NOME_BANCO_TESTE_PADRAO
  const principal = env.DB_NAME || NOME_BANCO_PRINCIPAL_PADRAO
  return validarNomeBancoDeTeste(nome, { bancoPrincipal: principal })
}

/**
 * Resolve e valida o nome do banco de testes de CONCORRENCIA.
 * Usa um banco separado para nao colidir com a suite de integracao.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {string} Nome validado do banco de teste de concorrencia.
 * @throws {Error} Se o nome configurado violar as protecoes.
 */
export function resolverNomeBancoConcorrencia(env = process.env) {
  const nome = env.DB_TEST_CONCORRENCIA_NAME || NOME_BANCO_CONCORRENCIA_PADRAO
  const principal = env.DB_NAME || NOME_BANCO_PRINCIPAL_PADRAO
  return validarNomeBancoDeTeste(nome, { bancoPrincipal: principal })
}

/**
 * Garante que as duas suites MySQL usem bancos DISTINTOS.
 *
 * Sem esta validacao, um erro de configuracao (por exemplo,
 * `DB_TEST_CONCORRENCIA_NAME=nassau_tickets_test`) faria as duas suites
 * rodarem em paralelo sobre o mesmo banco, com `DROP DATABASE` de uma
 * suite derrubando o banco da outra.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {{ integracao: string, concorrencia: string }} Nomes validados.
 * @throws {Error} Se os nomes forem iguais ou invalidos.
 */
export function validarBancosDeTesteDistintos(env = process.env) {
  const integracao = resolverNomeBancoDeTeste(env)
  const concorrencia = resolverNomeBancoConcorrencia(env)

  if (integracao === concorrencia) {
    throw new Error(
      '[seguranca-banco] As suites MySQL de integracao e de concorrencia precisam ' +
      `usar bancos diferentes, mas ambas estao configuradas para "${integracao}". ` +
      'Defina DB_TEST_NAME e DB_TEST_CONCORRENCIA_NAME com valores distintos.',
    )
  }

  return { integracao, concorrencia }
}

/**
 * Resolve as credenciais EXCLUSIVAS de teste.
 *
 * As suites MySQL nunca podem usar:
 *  - o usuario `root` (tem privilegio global sobre todos os bancos);
 *  - o usuario da aplicacao (`DB_USER`), que possui acesso ao banco principal;
 *  - a senha da aplicacao (`DB_PASSWORD`).
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {{ host: string, port: number, user: string, password: string }}
 * @throws {Error} Se as credenciais nao forem exclusivas de teste.
 */
export function resolverCredenciaisBancoTeste(env = process.env) {
  const user = String(env.DB_TEST_USER || '').trim()

  if (!user) {
    throw new Error(
      '[seguranca-banco] Defina DB_TEST_USER com um usuario MySQL EXCLUSIVO para os ' +
      'testes (ex.: nassau_tickets_test). As suites MySQL nao usam o usuario da ' +
      'aplicacao nem o root.',
    )
  }

  if (user.toLowerCase() === USUARIO_ROOT) {
    throw new Error(
      '[seguranca-banco] O usuario root nao pode ser usado para executar os testes ' +
      'MySQL. Crie um usuario exclusivo de testes, sem privileges sobre o banco principal.',
    )
  }

  const usuarioAplicacao = String(env.DB_USER || '').trim().toLowerCase()
  if (usuarioAplicacao && user.toLowerCase() === usuarioAplicacao) {
    throw new Error(
      `[seguranca-banco] DB_TEST_USER ("${user}") e igual ao usuario da aplicacao ` +
      '(DB_USER). As suites MySQL exigem credenciais exclusivas, sem acesso ao banco principal.',
    )
  }

  const port = Number(env.DB_TEST_PORT || env.DB_PORT || 3306)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`[seguranca-banco] Porta de teste invalida: "${env.DB_TEST_PORT}".`)
  }

  return {
    host: env.DB_TEST_HOST || env.DB_HOST || 'localhost',
    port,
    user,
    password: env.DB_TEST_PASSWORD ?? '',
  }
}

/**
 * Analisa as concessoes (`SHOW GRANTS`) do usuario de teste.
 *
 * Rejeita privilegios globais (`ON *.*`) e qualquer privilegio sobre o banco
 * principal da aplicacao: o usuario de teste so pode alcancar os bancos
 * `_test`.
 *
 * @param {string[]} concessoes - Linhas de `SHOW GRANTS`.
 * @param {Object} [opcoes]
 * @param {string|null} [opcoes.bancoPrincipal] - Banco principal da aplicacao.
 * @returns {{ ok: boolean, problemas: string[], concessoes: string[] }}
 */
export function analisarConcessoes(concessoes, { bancoPrincipal = null } = {}) {
  const lista = Array.isArray(concessoes) ? concessoes : []
  const problemas = []

  for (const item of lista) {
    const texto =
      typeof item === 'string' ? item : String(Object.values(item ?? {})[0] ?? '')
    const correspondencia =
      /^GRANT\s+(.+?)\s+ON\s+(?:`([^`]+)`|([A-Za-z0-9_$*]+))\.\*/i.exec(texto)
    if (!correspondencia) continue

    const privilegios = String(correspondencia[1] || '').trim()
    const escopo = String(correspondencia[2] || correspondencia[3] || '').toLowerCase()
    const somenteUsage = /^usage(\s*,\s*usage)*$/i.test(privilegios)

    if (escopo === '*') {
      // `GRANT USAGE ON *.*` e o grant padrao de um usuario sem privilegios
      // globais: e inofensivo. Qualquer outro privilegio global e perigoso.
      if (somenteUsage) continue
      problemas.push(
        'O usuario de testes possui privilegios GLOBAIS (ON *.*) e pode alterar ' +
        'qualquer banco do servidor.',
      )
      continue
    }

    const principal = String(bancoPrincipal || '').trim().toLowerCase()
    if (principal && escopo === principal) {
      problemas.push(
        `O usuario de testes possui privilegios sobre o banco principal da aplicacao ` +
        `("${bancoPrincipal}").`,
      )
    }
  }

  return { ok: problemas.length === 0, problemas, concessoes: lista }
}

/**
 * Verifica em tempo de execucao que o usuario de teste nao possui privilegios
 * globais nem sobre o banco principal da aplicacao.
 *
 * Deve ser chamada ANTES de qualquer comando destrutivo.
 *
 * @param {{ query: (sql: string) => Promise<unknown> }} connection - Conexao MySQL.
 * @param {Object} [opcoes]
 * @param {string|null} [opcoes.bancoPrincipal] - Banco principal da aplicacao.
 * @returns {Promise<{ ok: boolean, problemas: string[], concessoes: string[] }>}
 * @throws {Error} Se o usuario de teste tiver privilegios proibidos.
 */
export async function verificarPrivilegiosDoUsuarioDeTeste(
  connection,
  { bancoPrincipal = null } = {},
) {
  const [rows] = await connection.query('SHOW GRANTS FOR CURRENT_USER()')
  const analise = analisarConcessoes(rows, { bancoPrincipal })

  if (!analise.ok) {
    throw new Error(
      '[seguranca-banco] Credenciais de teste inseguras: ' +
      `${analise.problemas.join(' ')} ` +
      'Conceda privileges apenas aos bancos `_test` (sem `ON *.*` e sem acesso ' +
      'ao banco principal).',
    )
  }

  return analise
}

/**
 * Executa `DROP DATABASE IF EXISTS` de forma segura.
 *
 * A validacao ocorre ANTES do comando: se o nome nao for um banco de teste
 * exclusivo, nenhuma operacao destrutiva e realizada.
 *
 * @param {{ query: (sql: string) => Promise<unknown> }} connection - Conexao MySQL.
 * @param {string} nome - Nome do banco a descartar.
 * @param {Object} [opcoes]
 * @param {string|null} [opcoes.bancoPrincipal] - Banco principal da aplicacao.
 * @returns {Promise<string>} O nome validado do banco descartado.
 * @throws {Error} Se o nome violar as protecoes.
 */
export async function descartarBancoDeTeste(connection, nome, { bancoPrincipal = null } = {}) {
  const seguro = validarNomeBancoDeTeste(nome, { bancoPrincipal })
  await connection.query(`DROP DATABASE IF EXISTS \`${seguro}\``)
  return seguro
}
