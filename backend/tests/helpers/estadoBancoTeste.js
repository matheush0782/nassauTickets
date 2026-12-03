/**
 * Utilitarios de ISOLAMENTO e de controle de concorrencia para as suites MySQL.
 *
 * Objetivo:
 *  - Cada teste das suites `mysql-integration.test.js` e `mysql-concorrencia.test.js`
 *    deve passar tanto isolado quanto junto com os demais, em qualquer ordem.
 *    Para isso, o estado compartilhado (senhas, auditoria, prioridade do dia,
 *    ocupacao dos guiches e encerramento do expediente) e reiniciado antes de
 *    cada cenario.
 *  - Permitir ORDERNACAO DETERMINISTICA de transacoes concorrentes, usando
 *    bloqueios de linha do proprio MySQL (`FOR UPDATE`, `FOR UPDATE NOWAIT`),
 *    sem depender de relogio (`Date.now()`) para provar quem terminou primeiro.
 *  - Induzir falhas reais no meio de uma transacao (via `TRIGGER`) para
 *    comprovar o rollback do repositorio.
 *
 * Todas as operacoes aqui ocorrem exclusivamente em bancos descartaveis de
 * teste (ver `tests/helpers/segurancaBanco.js`).
 */

/**
 * Reinicia o estado mutavel do banco de teste.
 *
 * Remove as senhas (inclusive as que ficaram pendentes), a trilha de
 * auditoria e o registro de expediente do dia, e libera os guiches.
 * Nao altera usuarios nem a definicao dos guiches (seed).
 *
 * @param {import('mysql2/promise').Pool} pool - Pool de conexoes do banco de teste.
 * @returns {Promise<void>}
 */
export async function resetarEstadoBancoTeste(pool) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute('DELETE FROM auditoria_eventos')
    await connection.execute('DELETE FROM senhas')
    await connection.execute('UPDATE guiches SET atendente_atual_id = NULL')
    await connection.execute('DELETE FROM expediente_diario')
    await connection.commit()
  } catch (error) {
    try {
      await connection.rollback()
    } catch {
      /* a conexao ja pode estar invalida */
    }
    throw error
  } finally {
    connection.release()
  }
}

/**
 * Abre uma transacao que mantem um bloqueio de linha (X) sobre um registro.
 *
 * Usado para forçar a ordem de execucao entre transacoes concorrentes:
 * enquanto o lock e mantido, qualquer outra transacao que precise do mesmo
 * registro fica bloqueada.
 *
 * @param {import('mysql2/promise').Pool} pool - Pool do banco de teste.
 * @param {Object} parametros
 * @param {string} parametros.sql - `SELECT ...` (sem `FOR UPDATE`).
 * @param {unknown[]} [parametros.params] - Parametros da consulta.
 * @returns {Promise<{ connection: object, commit: () => Promise<void>, rollback: () => Promise<void>, liberar: () => Promise<void> }>}
 */
export async function abrirTransacaoComLock(pool, { sql, params = [] }) {
  const connection = await pool.getConnection()
  await connection.beginTransaction()
  await connection.execute(`${sql} FOR UPDATE`, params)

  let liberado = false
  const liberar = async () => {
    if (liberado) return
    liberado = true
    connection.release()
  }

  return {
    connection,
    async commit() {
      try {
        await connection.commit()
      } finally {
        await liberar()
      }
    },
    async rollback() {
      try {
        await connection.rollback()
      } finally {
        await liberar()
      }
    },
    liberar,
  }
}

/**
 * Verifica se um registro esta bloqueado por outra transacao.
 *
 * Usa `SELECT ... FOR UPDATE NOWAIT` (MySQL 8.0.1+): em vez de esperar pelo
 * lock, a consulta falha imediatamente com `ER_LOCK_NOWAIT` (3572) quando o
 * registro esta bloqueado. Isso permite um "barrier" deterministico: o teste
 * so avanca quando a transacao concorrente ja segurou o lock.
 *
 * @param {import('mysql2/promise').Pool} pool - Pool do banco de teste.
 * @param {Object} parametros
 * @param {string} parametros.sql - `SELECT ...` (sem `FOR UPDATE`).
 * @param {unknown[]} [parametros.params] - Parametros da consulta.
 * @returns {Promise<boolean>} `true` se o registro estiver bloqueado.
 */
export async function registroEstaBloqueado(pool, { sql, params = [] }) {
  const connection = await pool.getConnection()
  try {
    await connection.query(`${sql} FOR UPDATE NOWAIT`, params)
    return false
  } catch (error) {
    if (error?.code === 'ER_LOCK_NOWAIT' || error?.errno === 3572) return true
    throw error
  } finally {
    try {
      await connection.rollback()
    } catch {
      /* rollback sem transacao ativa e inofensivo */
    }
    connection.release()
  }
}

/**
 * Aguarda (com timeout) ate que um registro esteja bloqueado por outra
 * transacao.
 *
 * @param {import('mysql2/promise').Pool} pool - Pool do banco de teste.
 * @param {Object} parametros
 * @param {string} parametros.sql - `SELECT ...` (sem `FOR UPDATE`).
 * @param {unknown[]} [parametros.params] - Parametros da consulta.
 * @param {number} [parametros.timeoutMs=5000] - Tempo maximo de espera.
 * @param {number} [parametros.intervaloMs=25] - Intervalo entre tentativas.
 * @returns {Promise<boolean>} `true` se o lock foi observado.
 */
export async function aguardarRegistroBloqueado(
  pool,
  { sql, params = [], timeoutMs = 5000, intervaloMs = 25 },
) {
  const limite = Date.now() + timeoutMs
  while (Date.now() < limite) {
    if (await registroEstaBloqueado(pool, { sql, params })) return true
    await new Promise((resolve) => setTimeout(resolve, intervaloMs))
  }
  return false
}

/**
 * Codigo de erro do MySQL quando o binary log esta ativo e o usuario nao tem
 * privilegio `SUPER` para criar triggers (`log_bin_trust_function_creators=0`,
 * que e o padrao do MySQL 8.0).
 */
export const ERRO_TRIGGER_SEM_SUPER = 'ER_BINLOG_CREATE_ROUTINE_NEED_SUPER'

/**
 * Indica se o erro informado significa que o SERVIDOR nao permite criar
 * triggers para o usuario de teste.
 *
 * Nesse caso o teste de rollback real nao pode ser executado (e nao deve ser
 * considerado falha do codigo da aplicacao): o servidor exige `SUPER` ou a
 * desativacao do binlog. A suite deve avisar claramente o motivo.
 *
 * @param {any} error - Erro lancerado pelo MySQL.
 * @returns {boolean} `true` quando o trigger foi bloqueado pelo servidor.
 */
export function triggerBloqueadoPeloServidor(error) {
  return error?.code === ERRO_TRIGGER_SEM_SUPER || error?.errno === 1419
}

/**
 * Cria um trigger que provoca um erro real do MySQL em uma operacao.
 *
 * Usado para comprovar o rollback: quando o repositorio executa o `UPDATE`
 * protegido pelo trigger, o MySQL aborta a transacao e o repositorio precisa
 * reverter tudo (reserva da senha E prioridade).
 *
 * @param {import('mysql2/promise').Pool} pool - Pool do banco de teste.
 * @param {Object} parametros
 * @param {string} parametros.nome - Nome do trigger.
 * @param {string} parametros.tabela - Tabela alvo (`senhas`/`expediente_diario`).
 * @param {string} parametros.mensagem - Mensagem do erro simulado.
 * @param {string} [parametros.condicao] - Condicao extra (SQL) para o `SIGNAL`.
 * @returns {Promise<void>}
 */
export async function criarTriggerDeFalha(
  pool,
  { nome, tabela, mensagem, condicao = null },
) {
  const corpo = condicao
    ? `BEGIN IF (${condicao}) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${mensagem}'; END IF; END`
    : `BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${mensagem}'; END`

  const connection = await pool.getConnection()
  try {
    await connection.query(`DROP TRIGGER IF EXISTS \`${nome}\``)
    await connection.query(
      `CREATE TRIGGER \`${nome}\` BEFORE UPDATE ON \`${tabela}\` FOR EACH ROW ${corpo}`,
    )
  } finally {
    connection.release()
  }
}

/**
 * Remove os triggers de falha criados pelo teste.
 *
 * @param {import('mysql2/promise').Pool} pool - Pool do banco de teste.
 * @param {string[]} [nomes] - Nomes dos triggers a remover.
 * @returns {Promise<void>}
 */
export async function removerTriggersDeFalha(pool, nomes = []) {
  const connection = await pool.getConnection()
  try {
    for (const nome of nomes) {
      await connection.query(`DROP TRIGGER IF EXISTS \`${nome}\``)
    }
  } finally {
    connection.release()
  }
}
