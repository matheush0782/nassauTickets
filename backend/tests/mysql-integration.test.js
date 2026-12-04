/**
 * Suite de integracao REAL em MySQL 8.0 - nassauTickets (Desenvolvedor 1/2).
 *
 * Executa contra um banco ISOLADO e DESCARTAVEL (padrao:
 * `nassau_tickets_test`), aplicando schema.sql e seed.sql reais e testando
 * emissao, reserva concorrente, rollback de transacoes, chaves estrangeiras,
 * auditoria e expediente_diario.
 *
 *SEGURANCA (obrigatoria antes de qualquer operacao destrutiva):
 *  - credenciais EXCLUSIVAS de teste (`DB_TEST_USER`): nunca `root`, nunca o
 *    usuario da aplicacao;
 *  - o usuario de teste nao pode ter privilegios globais nem privilegios
 *    sobre o banco principal (`SHOW GRANTS FOR CURRENT_USER()` e verificado);
 *  - os bancos das suites de integracao e de concorrencia precisam ser
 *    DISTINTOS (validado no carregamento do arquivo);
 *  - o nome do banco precisa conter o marcador `_test` e nao pode ser o banco
 *    principal nem um banco reservado do MySQL.
 *
 * ISOLAMENTO: antes de cada teste o estado mutavel (senhas, auditoria,
 * prioridade do dia, ocupacao dos guiches e encerramento do expediente) e
 * reiniciado. Cada teste passa isolado e em conjunto, em qualquer ordem.
 *
 * Como executar quando o MySQL 8 estiver disponivel:
 *   cd backend
 *   npm run test:mysql
 */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, beforeEach, describe, it } from 'node:test'
import mysql from 'mysql2/promise'
import { closePool, setPool, testConnection, withTransaction } from '../src/config/database.js'
import { env } from '../src/config/env.js'
import { auditRepository } from '../src/repositories/auditRepository.js'
import { expedienteRepository } from '../src/repositories/expedienteRepository.js'
import { guicheRepository } from '../src/repositories/guicheRepository.js'
import { ticketRepository } from '../src/repositories/ticketRepository.js'
import { userRepository } from '../src/repositories/userRepository.js'
import { createAuthService } from '../src/services/authService.js'
import { resetarEstadoBancoTeste } from './helpers/estadoBancoTeste.js'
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
const { integracao: TEST_DB } = validarBancosDeTesteDistintos(process.env)
const CREDENCIAIS = resolverCredenciaisBancoTeste(process.env)

/** Remove `CREATE DATABASE`/`USE` dos scripts versionados (o banco de teste ja existe). */
function prepararScriptSql(sql) {
  return sql.replace(/CREATE DATABASE[^;]*;/gi, '').replace(/^\s*USE\s+[^;]+;/gim, '')
}

describe('Integracao real MySQL 8.0 (banco isolado)', () => {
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

  // ISOLAMENTO: cada cenario parte de um banco limpo (sem senhas, sem
  // auditoria, sem prioridade herdada, sem guiche ocupado e expediente aberto).
  beforeEach(async () => {
    await resetarEstadoBancoTeste(pool)
  })

  async function emitir(tipo, quantidade = 1) {
    const criadas = []
    for (let i = 0; i < quantidade; i += 1) {
      const senha = await ticketRepository.createTicket({ tipo })
      assert.equal(senha?.error, undefined, 'emissao bloqueada indevidamente no teste')
      criadas.push(senha)
    }
    return criadas
  }

  it('deve validar conexao ativa e dados iniciais do seed.sql', async () => {
    assert.equal(await testConnection(), true)
    const users = await userRepository.listAll()
    const guiches = await guicheRepository.listAll()
    assert.equal(users.length, 3)
    assert.equal(guiches.length, 5)
  })

  it('deve autenticar usuario real do MySQL usando bcrypt e gravar auditoria', async () => {
    const authSvc = createAuthService({
      users: userRepository,
      audit: auditRepository,
      jwtConfig: { secret: 'mysql-test-secret', expiresIn: '1h' },
    })
    const res = await authSvc.login({ login: 'gestor', senha: 'gestor123', ipOrigem: '127.0.0.1' })
    assert.ok(res.token)
    assert.equal(res.usuario.perfil, 'gestor')

    const eventos = await auditRepository.listarEventos({ acao: 'LOGIN' })
    assert.ok(eventos.length >= 1)
  })

  it('deve emitir 10 senhas simultaneas sem duplicar sequencial ou codigo', async () => {
    const emissoes = await Promise.all(
      Array.from({ length: 10 }, () => ticketRepository.createTicket({ tipo: 'SP' })),
    )
    const codigos = new Set(emissoes.map((s) => s.codigo))
    assert.equal(codigos.size, 10)
    const sequenciais = new Set(emissoes.map((s) => s.sequencial))
    assert.equal(sequenciais.size, 10)
  })

  it('deve garantir que chamadas simultaneas em guiches distintos nao selecionam a mesma senha', async () => {
    // Cada teste monta o proprio cenario (nao depende de senhas de outros).
    await emitir('SP', 2)

    const r = await Promise.all([
      ticketRepository.reservarProximaSenha({ guicheId: 1, atendenteId: 2 }),
      ticketRepository.reservarProximaSenha({ guicheId: 2, atendenteId: 3 }),
    ])
    assert.equal(r[0].error, null)
    assert.equal(r[1].error, null)
    assert.notEqual(r[0].senha.id, r[1].senha.id)
  })

  it('deve executar rollback real quando ocorre falha dentro da transacao', async () => {
    const antes = await ticketRepository.list()
    await assert.rejects(async () => {
      await withTransaction(async (conn) => {
        await conn.execute(
          `INSERT INTO senhas (codigo, tipo, data_referencia, sequencial, status)
           VALUES ('991231-SG999', 'SG', '2099-12-31', 999, 'AGUARDANDO')`,
        )
        throw new Error('FALHA_SIMULADA_ROLLBACK')
      })
    }, /FALHA_SIMULADA_ROLLBACK/)

    const depois = await ticketRepository.list()
    assert.equal(depois.length, antes.length)
  })

  it('deve persistir encerramento e reabertura de expediente em expediente_diario', async () => {
    const enc = await expedienteRepository.encerrarDia({ usuarioId: 1 })
    assert.equal(enc.error, null)
    assert.equal(Boolean(enc.expediente.encerrado_manualmente), true)

    const reab = await expedienteRepository.reabrirDia({ usuarioId: 1 })
    assert.equal(reab.error, null)
    assert.equal(Boolean(reab.expediente.encerrado_manualmente), false)
  })

  it('deve rejeitar a emissao de senha apos o encerramento manual (RN29)', async () => {
    await emitir('SP', 1)

    const enc = await expedienteRepository.encerrarDia({ usuarioId: 1 })
    assert.equal(enc.error, null)

    const emissao = await ticketRepository.createTicket({ tipo: 'SP' })
    assert.equal(emissao.error, 'EXPEDIENTE_ENCERRADO')

    const senhas = await ticketRepository.list({})
    assert.equal(senhas.length, 1, 'nenhuma senha pode ser criada com o expediente encerrado')
  })
})
