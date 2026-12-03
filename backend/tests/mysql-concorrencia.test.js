/**
 * Testes de CONCORRENCIA REAL no MySQL 8.0 - nassauTickets (Desenvolvedor 2).
 *
 * Esta suite NAO e valida por repositorios em memoria: todas as operacoes
 * concorrentes sao executadas contra um banco MySQL 8 real, usando conexoes
 * distintas do pool (cada transacao simultanea obtem sua propria conexao).
 *
 * Requisitos cobertos:
 *  - RNF14 / RN27: cada senha vai para um unico guiche.
 *  - RN18 / RNF15: um guiche ocupado nao recebe outra senha.
 *  - Atomicidade: a reserva da senha e a atualizacao de `ultimo_tipo_chamado`
 *    (prioridade global) ocorrem na mesma transacao.
 *  - Rollback: falhas dentro da transacao nao deixam dados inconsistentes.
 *  - RN19 / RN29: encerramento do expediente nao pode ser contornado por
 *    requisicoes simultaneas (nem por emissao, nem por chamada).
 *  - RN28: reinicio diario da prioridade e descarte de senhas de dias anteriores.
 *
 * ISOLAMENTO: antes de cada teste o estado mutavel do banco e reiniciado
 * (senhas, auditoria, prioridade do dia, guiches ocupados e encerramento do
 * expediente). Cada teste funciona isolado e em conjunto, em qualquer ordem.
 *
 * ORDENACAO DETERMINISTICA: a ordenacao entre transacoes concorrentes e
 * provada com bloqueios de linha do proprio MySQL (`FOR UPDATE` /
 * `FOR UPDATE NOWAIT`), sem comparar `Date.now()`. O teste segura um lock,
 * espera a transacao concorrente bloquear nele (barrier deterministico) e so
 * entao libera o lock, provando qual transacao entrou primeiro.
 *
 * SEGURANCA: banco EXCLUSIVO e descartavel, credenciais EXCLUSIVAS de teste
 * (`DB_TEST_USER`, nunca `root`), sem privilegios sobre o banco principal e
 * sem privilegios globais. Ver `tests/helpers/segurancaBanco.js`.
 *
 * Como executar:
 *   cd backend
 *   npm run test:mysql
 */

import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, afterEach, before, beforeEach, describe, it } from 'node:test'
import mysql from 'mysql2/promise'

import { closePool, setPool, withTransaction } from '../src/config/database.js'
import { env } from '../src/config/env.js'
import { expedienteRepository } from '../src/repositories/expedienteRepository.js'
import {
  formatarDataReferencia,
  ticketRepository,
} from '../src/repositories/ticketRepository.js'
import { createDomainIntegrations } from '../src/services/domainAdapter.js'
import { createTicketService } from '../src/services/ticketService.js'
import {
  aguardarRegistroBloqueado,
  abrirTransacaoComLock,
  criarTriggerDeFalha,
  removerTriggersDeFalha,
  resetarEstadoBancoTeste,
  triggerBloqueadoPeloServidor,
} from './helpers/estadoBancoTeste.js'
import {
  descartarBancoDeTeste,
  resolverCredenciaisBancoTeste,
  validarBancosDeTesteDistintos,
  validarNomeBancoDeTeste,
  verificarPrivilegiosDoUsuarioDeTeste,
} from './helpers/segurancaBanco.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const schemaPath = path.resolve(__dirname, '../database/schema.sql')
const seedPath = path.resolve(__dirname, '../database/seed.sql')

/**
 * Validacoes executadas NO CARREGAMENTO do arquivo, antes de qualquer
 * conexao ou comando destrutivo. Qualquer erro aqui aborta a suite.
 */
const { concorrencia: TEST_DB } = validarBancosDeTesteDistintos(process.env)
const CREDENCIAIS = resolverCredenciaisBancoTeste(process.env)

/** Numero de guiches disponiveis no seed (1..5). */
const GUICHE_A = 1
const GUICHE_B = 2
const GUICHE_C = 3

/** Triggers usados para provar o rollback (removidos ao fim de cada teste). */
const TRIGGERS = ['trg_falha_update_senhas', 'trg_falha_update_prioridade']

/** Remove `CREATE DATABASE`/`USE` dos scripts versionados (o banco de teste ja existe). */
function prepararScriptSql(sql) {
  return sql.replace(/CREATE DATABASE[^;]*;/gi, '').replace(/^\s*USE\s+[^;]+;/gim, '')
}

describe('Concorrencia real MySQL 8.0 (conexoes distintas)', () => {
  let pool
  let bancoCriado = false

  before(async () => {
    const adminConn = await mysql.createConnection({
      host: CREDENCIAIS.host,
      port: CREDENCIAIS.port,
      user: CREDENCIAIS.user,
      password: CREDENCIAIS.password,
      multipleStatements: true,
    })

    try {
      // O usuario de teste nao pode ter privilegios globais nem sobre o banco
      // principal da aplicacao (verificado antes de qualquer operacao).
      await verificarPrivilegiosDoUsuarioDeTeste(adminConn, {
        bancoPrincipal: env.db.database,
      })

      await descartarBancoDeTeste(adminConn, TEST_DB, { bancoPrincipal: env.db.database })
      await adminConn.query(
        `CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      )
      bancoCriado = true
      await adminConn.query(`USE \`${TEST_DB}\``)

      const schemaSql = prepararScriptSql(await fs.readFile(schemaPath, 'utf-8'))
      await adminConn.query(schemaSql)

      const seedSql = prepararScriptSql(await fs.readFile(seedPath, 'utf-8'))
      await adminConn.query(seedSql)
    } finally {
      await adminConn.end()
    }

    pool = mysql.createPool({
      host: CREDENCIAIS.host,
      port: CREDENCIAIS.port,
      user: CREDENCIAIS.user,
      password: CREDENCIAIS.password,
      database: TEST_DB,
      waitForConnections: true,
      connectionLimit: 10,
      timezone: 'Z',
    })
    setPool(pool)
  })

  after(async () => {
    await closePool()
    if (!bancoCriado) return
    // Valida o nome ANTES de abrir qualquer conexao: nenhuma operacao
    // destrutiva pode ser tentada sobre um banco nao descartavel.
    const seguro = validarNomeBancoDeTeste(TEST_DB, { bancoPrincipal: env.db.database })
    const adminConn = await mysql.createConnection({
      host: CREDENCIAIS.host,
      port: CREDENCIAIS.port,
      user: CREDENCIAIS.user,
      password: CREDENCIAIS.password,
    })
    try {
      await descartarBancoDeTeste(adminConn, seguro, { bancoPrincipal: env.db.database })
    } finally {
      await adminConn.end()
    }
  })

  // ISOLAMENTO entre os cenarios: cada teste parte de um banco limpo.
  beforeEach(async () => {
    await resetarEstadoBancoTeste(pool)
  })

  afterEach(async () => {
    await removerTriggersDeFalha(pool, TRIGGERS)
  })

  async function recriarPool() {
    await closePool()
    pool = mysql.createPool({
      host: CREDENCIAIS.host,
      port: CREDENCIAIS.port,
      user: CREDENCIAIS.user,
      password: CREDENCIAIS.password,
      database: TEST_DB,
      waitForConnections: true,
      connectionLimit: 10,
      timezone: 'Z',
    })
    setPool(pool)
  }

  async function emitir(tipo, quantidade = 1, dataReferencia = null) {
    const criadas = []
    for (let i = 0; i < quantidade; i += 1) {
      const senha = await ticketRepository.createTicket({ tipo, dataReferencia })
      assert.equal(
        senha?.error,
        undefined,
        `emissao bloqueada indevidamente no teste (${tipo})`,
      )
      criadas.push(senha)
    }
    return criadas
  }

  async function lerUltimoTipoChamado(dataReferencia = null) {
    const ref = dataReferencia || formatarDataReferencia()
    const [rows] = await pool.execute(
      `SELECT ultimo_tipo_chamado FROM expediente_diario
       WHERE data_referencia = ?`,
      [ref],
    )
    return rows[0]?.ultimo_tipo_chamado ?? null
  }

  async function listarSenhas(filtros = {}) {
    const condicoes = []
    const params = []
    if (filtros.status) {
      condicoes.push('status = ?')
      params.push(filtros.status)
    }
    if (filtros.dataReferencia) {
      condicoes.push('data_referencia = ?')
      params.push(filtros.dataReferencia)
    }
    const where = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : ''
    const [rows] = await pool.execute(`SELECT * FROM senhas ${where} ORDER BY id ASC`, params)
    return rows
  }

  async function lerExpediente(dataReferencia = null) {
    const ref = dataReferencia || formatarDataReferencia()
    const [rows] = await pool.execute(
      `SELECT * FROM expediente_diario WHERE data_referencia = ?`,
      [ref],
    )
    return rows[0] || null
  }

  it('deve entregar senhas distintas a guiches que chamam simultaneamente (RN27, RNF14)', async () => {
    await emitir('SP', 4)
    await emitir('SE', 2)

    // Chamadas simultaneas: o pool entrega conexoes diferentes a cada uma.
    const resultados = await Promise.all([
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 }),
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_B, atendenteId: 3 }),
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_C, atendenteId: 2 }),
    ])

    for (const resultado of resultados) {
      assert.equal(resultado.error, null)
    }
    const ids = resultados.map((r) => r.senha.id)
    assert.equal(new Set(ids).size, ids.length, 'nenhuma senha pode ser repetida entre guiches')

    const guiches = resultados.map((r) => r.senha.guiche_id)
    assert.equal(new Set(guiches).size, guiches.length, 'nenhum guiche pode receber duas senhas')
  })

  it('nao deve entregar uma segunda senha a um guiche ja ocupado (RN18, RNF15)', async () => {
    await emitir('SP', 2)

    const primeira = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })
    assert.equal(primeira.error, null)

    const segunda = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })
    assert.equal(segunda.error, 'GUICHE_HAS_ACTIVE_TICKET')
  })

  it('nao deve permitir que dois guiches disputem uma unica senha (RNF14)', async () => {
    await emitir('SP', 1)

    const [primeira, segunda] = await Promise.all([
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 }),
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_B, atendenteId: 3 }),
    ])

    const sucessos = [primeira, segunda].filter((r) => r.error === null)
    const falhas = [primeira, segunda].filter((r) => r.error !== null)
    assert.equal(sucessos.length, 1, 'apenas um guiche pode receber a senha')
    assert.equal(falhas.length, 1)
    assert.equal(falhas[0].error, 'EMPTY_QUEUE')

    const chamadas = await listarSenhas({ status: 'CHAMADA' })
    assert.equal(chamadas.length, 1, 'a senha nao pode estar em dois guiches')
  })

  it('nao deve permitir que duas reservas simultaneas ocupem o mesmo guiche (RN18, RNF15)', async () => {
    await emitir('SP', 2)

    const [primeira, segunda] = await Promise.all([
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 }),
      ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 }),
    ])

    const sucessos = [primeira, segunda].filter((r) => r.error === null)
    const falhas = [primeira, segunda].filter((r) => r.error !== null)
    assert.equal(sucessos.length, 1, 'o guiche so pode receber uma senha')
    assert.equal(falhas.length, 1)
    assert.equal(falhas[0].error, 'GUICHE_HAS_ACTIVE_TICKET')

    const ativas = await listarSenhas({ status: 'CHAMADA' })
    assert.equal(ativas.length, 1)
    assert.equal(Number(ativas[0].guiche_id), GUICHE_A)
  })

  it('deve manter a prioridade global consistente entre guiches (RN04-RN08, RN27)', async () => {
    await emitir('SG', 2)
    await emitir('SE', 2)
    await emitir('SP', 3)

    // 1a chamada: SP (maior prioridade), mesmo com SG/SE emitidos antes.
    const primeira = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })
    assert.equal(primeira.senha.tipo, 'SP')

    // 2a chamada em OUTRO guiche: deve ser SE (preferencia de SE sobre SG).
    const segunda = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_B,
      atendenteId: 3,
    })
    assert.equal(segunda.senha.tipo, 'SE')

    // 3a chamada: volta para SP (alternancia).
    const terceira = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_C,
      atendenteId: 2,
    })
    assert.equal(terceira.senha.tipo, 'SP')
  })

  it('deve persistir a prioridade atomicamente junto com a reserva (RN27, RNF14)', async () => {
    await emitir('SP', 1)
    await emitir('SE', 1)

    await ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 })
    assert.equal(await lerUltimoTipoChamado(), 'SP')

    await ticketRepository.reservarProximaSenha({ guicheId: GUICHE_B, atendenteId: 3 })
    assert.equal(await lerUltimoTipoChamado(), 'SE')
  })

  it('deve preservar a prioridade persistida apos o reinicio do backend (RN28)', async () => {
    // Simula o reinicio: fecha e recria o pool, mantendo o banco intacto.
    await recriarPool()

    await emitir('SP', 1)
    await emitir('SE', 1)

    const primeira = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })
    assert.equal(primeira.senha.tipo, 'SP')

    await recriarPool()

    const depoisDoReinicio = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_B,
      atendenteId: 3,
    })
    assert.equal(depoisDoReinicio.senha.tipo, 'SE')
  })

  it('nao deve deixar dados inconsistentes quando a transacao falha (rollback)', async () => {
    const antes = await ticketRepository.list({ status: 'AGUARDANDO' })

    await assert.rejects(async () => {
      await withTransaction(async (conn) => {
        await conn.execute(
          `INSERT INTO senhas (codigo, tipo, data_referencia, sequencial, status)
           VALUES ('991231-XX999', 'SP', '2099-12-31', 998, 'AGUARDANDO')`,
        )
        throw new Error('FALHA_SIMULADA_CONCORRENCIA')
      })
    }, /FALHA_SIMULADA_CONCORRENCIA/)

    const depois = await ticketRepository.list({ status: 'AGUARDANDO' })
    assert.equal(depois.length, antes.length)
  })

  it('deve reverter a reserva quando a atualizacao da senha falha no meio (rollback real)', async (t) => {
    const [senha] = await emitir('SP', 1)

    // Trigger que faz o MySQL abortar a transacao no momento em que o
    // repositorio marca a senha como CHAMADA.
    try {
      await criarTriggerDeFalha(pool, {
        nome: 'trg_falha_update_senhas',
        tabela: 'senhas',
        mensagem: 'FALHA_SIMULADA_UPDATE_SENHA',
      })
    } catch (error) {
      if (!triggerBloqueadoPeloServidor(error)) throw error
      await removerTriggersDeFalha(pool, TRIGGERS)
      t.skip(
        'O servidor MySQL exige privilegio SUPER para criar triggers ' +
          '(binlog ativo). No servidor de teste, defina ' +
          'log_bin_trust_function_creators=1 ou desative o binlog.',
      )
      return
    }

    await assert.rejects(
      () => ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 }),
      /FALHA_SIMULADA_UPDATE_SENHA/,
    )

    await removerTriggersDeFalha(pool, TRIGGERS)

    const depois = await ticketRepository.findById(senha.id)
    assert.equal(depois.status, 'AGUARDANDO', 'a reserva deve ter sido revertida')
    assert.equal(depois.guiche_id, null)
    assert.equal(await lerUltimoTipoChamado(), null, 'a prioridade nao pode ter sido persistida')
  })

  it('deve reverter a reserva quando a atualizacao da prioridade falha no meio (rollback real)', async (t) => {
    const [senha] = await emitir('SP', 1)

    // Trigger que aborta a transacao apenas quando a prioridade global muda.
    try {
      await criarTriggerDeFalha(pool, {
        nome: 'trg_falha_update_prioridade',
        tabela: 'expediente_diario',
        mensagem: 'FALHA_SIMULADA_UPDATE_PRIORIDADE',
        condicao: 'NOT (NEW.ultimo_tipo_chamado <=> OLD.ultimo_tipo_chamado)',
      })
    } catch (error) {
      if (!triggerBloqueadoPeloServidor(error)) throw error
      await removerTriggersDeFalha(pool, TRIGGERS)
      t.skip(
        'O servidor MySQL exige privilegio SUPER para criar triggers ' +
          '(binlog ativo). No servidor de teste, defina ' +
          'log_bin_trust_function_creators=1 ou desative o binlog.',
      )
      return
    }

    await assert.rejects(
      () => ticketRepository.reservarProximaSenha({ guicheId: GUICHE_A, atendenteId: 2 }),
      /FALHA_SIMULADA_UPDATE_PRIORIDADE/,
    )

    await removerTriggersDeFalha(pool, TRIGGERS)

    const depois = await ticketRepository.findById(senha.id)
    assert.equal(depois.status, 'AGUARDANDO', 'a reserva deve ter sido revertida')
    assert.equal(depois.guiche_id, null)
    assert.equal(await lerUltimoTipoChamado(), null, 'a prioridade nao pode ter sido persistida')
  })

  it('deve bloquear a emissao apos o encerramento manual do expediente (RN29)', async () => {
    await emitir('SP', 1)

    const encerramento = await expedienteRepository.encerrarDia({ usuarioId: 1 })
    assert.equal(encerramento.error, null)

    const emissao = await ticketRepository.createTicket({ tipo: 'SP' })
    assert.equal(emissao.error, 'EXPEDIENTE_ENCERRADO')

    const senhas = await listarSenhas({})
    assert.equal(senhas.length, 1, 'nenhuma senha pode ser criada com o expediente encerrado')
  })

  it('nao deve emitir senha quando o encerramento manual ocorre durante a emissao (RN29, ordenacao deterministica)', async () => {
    const hoje = formatarDataReferencia()
    const [pendente] = await emitir('SP', 1)

    // 1. O teste segura o lock da senha pendente: o encerramento consegue
    //    adquirir o lock do expediente, mas trava ao tentar descartar a senha.
    const lockSenha = await abrirTransacaoComLock(pool, {
      sql: 'SELECT id FROM senhas WHERE id = ?',
      params: [pendente.id],
    })

    // 2. O encerramento comeca e bloqueia aguardando a senha que o teste segura.
    const encerramento = expedienteRepository.encerrarDia({ usuarioId: 1 })

    // 3. Barrier deterministico: so avanca quando o encerramento ja detem o
    //    lock do expediente do dia (nenhuma comparacao de relogio).
    const bloqueado = await aguardarRegistroBloqueado(pool, {
      sql: 'SELECT data_referencia FROM expediente_diario WHERE data_referencia = ?',
      params: [hoje],
    })
    assert.equal(bloqueado, true, 'o encerramento deveria estar em transacao sobre o dia')

    // 4. A emissao comeca enquanto o encerramento esta em andamento.
    const emissao = ticketRepository.createTicket({ tipo: 'SP' })

    // 5. Libera a senha pendente: o encerramento concludes e so entao a
    //    emissao consegue avaliar o estado do expediente.
    await lockSenha.commit()

    assert.equal((await encerramento).error, null)

    const resultadoEmissao = await emissao
    assert.equal(
      resultadoEmissao.error,
      'EXPEDIENTE_ENCERRADO',
      'a emissao posterior ao encerramento deve ser bloqueada',
    )

    const senhas = await listarSenhas({})
    assert.equal(senhas.length, 1, 'a senha nao pode ter sido criada apos o encerramento')
    assert.equal(senhas[0].status, 'DESCARTADA', 'a senha pendente foi descartada no encerramento')
    assert.equal(Boolean((await lerExpediente()).encerrado_manualmente), true)
  })

  it('nao deve permitir que uma chamada simultanea contorne o encerramento do expediente (RN29, ordenacao deterministica)', async () => {
    const hoje = formatarDataReferencia()
    await emitir('SP', 2)

    // 1. O teste segura o lock do guiche: a chamada acquires o lock do
    //    expediente (primeiro lock da transacao) e trava ao buscar o guiche.
    const lockGuiche = await abrirTransacaoComLock(pool, {
      sql: 'SELECT id FROM guiches WHERE id = ?',
      params: [GUICHE_A],
    })

    const chamada = ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })

    // 2. Barrier: a chamada ja detem o lock do expediente do dia.
    const bloqueado = await aguardarRegistroBloqueado(pool, {
      sql: 'SELECT data_referencia FROM expediente_diario WHERE data_referencia = ?',
      params: [hoje],
    })
    assert.equal(bloqueado, true, 'a chamada deveria estar em transacao sobre o dia')

    // 3. O encerramento comeca enquanto a chamada esta em andamento.
    const encerramento = expedienteRepository.encerrarDia({ usuarioId: 1 })

    // 4. Libera o guiche: a chamada conclui ANTES do encerramento.
    await lockGuiche.commit()

    const resultadoChamada = await chamada
    const resultadoEncerramento = await encerramento

    assert.equal(resultadoEncerramento.error, null)
    assert.equal(
      resultadoChamada.error,
      null,
      'a chamada que obtive o lock antes do encerramento deve ser concedida',
    )

    const chamadas = await listarSenhas({ status: 'CHAMADA' })
    assert.equal(chamadas.length, 1)
    assert.equal(Number(chamadas[0].guiche_id), GUICHE_A)
    assert.ok(chamadas[0].primeira_chamada_em, 'a senha chamada precisa ter marca de chamada')

    // Nenhuma senha pode ficar pendente depois do encerramento.
    assert.equal((await listarSenhas({ status: 'AGUARDANDO' })).length, 0)
    assert.equal(Boolean((await lerExpediente()).encerrado_manualmente), true)

    // Prova de ordenacao: uma chamada posterior ao encerramento e rejeitada.
    const posterior = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_B,
      atendenteId: 3,
    })
    assert.equal(posterior.error, 'EXPEDIENTE_ENCERRADO')
  })

  it('deve rejeitar a chamada que tenta entrar depois do encerramento ja concluido (RN29, ordenacao deterministica)', async () => {
    const hoje = formatarDataReferencia()
    const [pendente] = await emitir('SP', 1)

    // 1. O teste segura o lock da senha pendente: o encerramento adquire o
    //    lock do expediente e trava ao descartar a senha.
    const lockSenha = await abrirTransacaoComLock(pool, {
      sql: 'SELECT id FROM senhas WHERE id = ?',
      params: [pendente.id],
    })

    const encerramento = expedienteRepository.encerrarDia({ usuarioId: 1 })

    const bloqueado = await aguardarRegistroBloqueado(pool, {
      sql: 'SELECT data_referencia FROM expediente_diario WHERE data_referencia = ?',
      params: [hoje],
    })
    assert.equal(bloqueado, true, 'o encerramento deveria estar em transacao sobre o dia')

    // 2. A chamada comeca enquanto o encerramento esta em andamento.
    const chamada = ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })

    // 3. Libera a senha: o_encerramento conclui antes da chamada.
    await lockSenha.commit()

    assert.equal((await encerramento).error, null)

    const resultadoChamada = await chamada
    assert.equal(
      resultadoChamada.error,
      'EXPEDIENTE_ENCERRADO',
      'a chamada posterior ao encerramento deve ser bloqueada',
    )

    assert.equal((await listarSenhas({ status: 'CHAMADA' })).length, 0)
    assert.equal((await listarSenhas({ status: 'AGUARDANDO' })).length, 0)
    assert.equal(Boolean((await lerExpediente()).encerrado_manualmente), true)
  })

  it('nao deve emitir senha pela camada de servico depois do encerramento manual (RN29)', async () => {
    const servico = createTicketService({
      tickets: ticketRepository,
      audit: { registrarEvento: async () => {} },
      domain: createDomainIntegrations({
        agora: () => new Date('2026-12-02T10:00:00-03:00'),
      }),
    })

    const encerramento = await expedienteRepository.encerrarDia({ usuarioId: 1 })
    assert.equal(encerramento.error, null)

    await assert.rejects(
      () => servico.emitirSenha({ tipo: 'SP' }),
      (erro) => erro?.code === 'EXPEDIENTE_ENCERRADO',
    )

    assert.equal((await listarSenhas({})).length, 0, 'nenhuma senha pode ser emitida')
  })

  it('deve permitir que o guiche seja liberado e reutilizado apos finalizar (RN18)', async () => {
    await emitir('SG', 1)

    const reserva = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_C,
      atendenteId: 2,
    })
    assert.equal(reserva.error, null)

    const bloqueada = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_C,
      atendenteId: 2,
    })
    assert.equal(bloqueada.error, 'GUICHE_HAS_ACTIVE_TICKET')

    await ticketRepository.iniciarAtendimento({ senhaId: reserva.senha.id, atendenteId: 2 })
    await ticketRepository.finalizarAtendimento({ senhaId: reserva.senha.id, atendenteId: 2 })

    await emitir('SG', 1)
    const reutilizado = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_C,
      atendenteId: 2,
    })
    assert.equal(reutilizado.error, null)
  })

  it('deve reiniciar a prioridade no inicio de um novo dia (RN28)', async () => {
    const hoje = formatarDataReferencia()
    const ontem = formatarDataReferencia(new Date(Date.now() - 86400000))

    // Estado do dia anterior: a prioridade terminou em SE.
    await pool.execute(
      `INSERT INTO expediente_diario (data_referencia, ultimo_tipo_chamado)
       VALUES (?, 'SE')
       ON DUPLICATE KEY UPDATE ultimo_tipo_chamado = 'SE'`,
      [ontem],
    )

    await emitir('SP', 1)
    await emitir('SE', 1)

    const primeira = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })
    assert.equal(
      primeira.senha.tipo,
      'SP',
      'a prioridade do novo dia deve comecear zerada, sem herdar o dia anterior',
    )
    assert.equal(await lerUltimoTipoChamado(hoje), 'SP')
    assert.equal(await lerUltimoTipoChamado(ontem), 'SE', 'o dia anterior nao pode ser alterado')
  })

  it('deve descartar as senhas pendentes de dias anteriores (RN28)', async () => {
    const ontem = formatarDataReferencia(new Date(Date.now() - 86400000))

    const [antiga] = await emitir('SP', 1, ontem)
    await emitir('SP', 1)

    const reserva = await ticketRepository.reservarProximaSenha({
      guicheId: GUICHE_A,
      atendenteId: 2,
    })
    assert.equal(reserva.error, null)

    const antigaDepois = await ticketRepository.findById(antiga.id)
    assert.equal(
      antigaDepois.status,
      'DESCARTADA',
      'senhas de dias anteriores que ficaram na fila devem ser descartadas',
    )
  })
})
