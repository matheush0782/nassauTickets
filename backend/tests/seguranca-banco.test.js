/**
 * Testes da protecao contra operacoes destrutivas de banco de dados.
 *
 * A suite `tests/mysql-integration.test.js` executa `DROP DATABASE` a cada
 * execucao. Este arquivo garante que essa operacao NUNCA pode atingir o banco
 * principal da aplicacao, um banco reservado do MySQL ou qualquer banco que
 * nao seja explicitamente marcado como exclusivo de teste.
 *
 * Cobre tambem as credenciais: as suites MySQL exigem um usuario EXCLUSIVO de
 * teste (nunca `root`, nunca o usuario da aplicacao), sem privilegios
 * globais e sem privilegios sobre o banco principal.
 *
 * Estes testes NAO exigem MySQL instalado: sao testes unitarios da protecao.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  NOME_BANCO_TESTE_PADRAO,
  NOMES_RESERVADOS,
  analisarConcessoes,
  resolverCredenciaisBancoTeste,
  resolverNomeBancoConcorrencia,
  resolverNomeBancoDeTeste,
  validarBancosDeTesteDistintos,
  validarNomeBancoDeTeste,
} from './helpers/segurancaBanco.js'

describe('Protecao contra DROP DATABASE destrutivo', () => {
  it('deve aceitar o nome padrao do banco de teste', () => {
    assert.equal(validarNomeBancoDeTeste(NOME_BANCO_TESTE_PADRAO), 'nassau_tickets_test')
    assert.equal(validarNomeBancoDeTeste('meu_projeto_test'), 'meu_projeto_test')
    assert.equal(validarNomeBancoDeTeste('teste_123_test'), 'teste_123_test')
  })

  it('deve rejeitar o banco principal da aplicacao', () => {
    assert.throws(
      () => validarNomeBancoDeTeste('nassau_tickets', { bancoPrincipal: 'nassau_tickets' }),
      /banco principal da aplicacao/,
    )
  })

  it('deve rejeitar o banco definido em DB_NAME, mesmo com outro nome padrao', () => {
    assert.throws(
      () => validarNomeBancoDeTeste('producao_db', { bancoPrincipal: 'producao_db' }),
      /banco principal da aplicacao/,
    )
  })

  it('deve rejeitar bancos reservados do MySQL', () => {
    for (const nome of NOMES_RESERVADOS) {
      assert.throws(
        () => validarNomeBancoDeTeste(nome),
        /reservado do MySQL|banco principal da aplicacao/,
        `esperava rejeicao para ${nome}`,
      )
    }
  })

  it('deve rejeitar bancos que nao contem o marcador _test', () => {
    for (const nome of ['meu_projeto', 'teste_acabado', 'dados', 'nassau_tickets_staging']) {
      assert.throws(
        () => validarNomeBancoDeTeste(nome, { bancoPrincipal: 'outro_banco' }),
        /nao contem o marcador "_test"/,
        `esperava rejeicao para ${nome}`,
      )
    }
  })

  it('deve aceitar bancos com marcador _test no inicio, meio ou fim', () => {
    assert.equal(validarNomeBancoDeTeste('test_meu_projeto'), 'test_meu_projeto')
    assert.equal(
      validarNomeBancoDeTeste('nassau_tickets_test_concorrencia'),
      'nassau_tickets_test_concorrencia',
    )
    assert.equal(validarNomeBancoDeTeste('nassau_tickets_test'), 'nassau_tickets_test')
  })

  it('deve rejeitar nomes com caracteres perigosos (injecao de SQL)', () => {
    const nomesPerigosos = [
      'nassau_tickets_test`; DROP DATABASE mysql; --',
      'nassau tickets test',
      'nassau_tickets_test;',
      'nassau_tickets_test`',
      'Nassau_Tickets_Test',
    ]
    for (const nome of nomesPerigosos) {
      assert.throws(
        () => validarNomeBancoDeTeste(nome, { bancoPrincipal: 'outro_banco' }),
        /Nome de banco invalido/,
        `esperava rejeicao para ${nome}`,
      )
    }
  })

  it('deve rejeitar nome vazio ou ausente', () => {
    assert.throws(() => validarNomeBancoDeTeste(''), /obrigatorio/)
    assert.throws(() => validarNomeBancoDeTeste(null), /obrigatorio/)
    assert.throws(() => validarNomeBancoDeTeste(undefined), /obrigatorio/)
    assert.throws(() => validarNomeBancoDeTeste(123), /obrigatorio/)
  })

  it('deve resolver o nome a partir das variaveis de ambiente', () => {
    assert.equal(
      resolverNomeBancoDeTeste({}),
      NOME_BANCO_TESTE_PADRAO,
    )
    assert.equal(
      resolverNomeBancoDeTeste({ DB_TEST_NAME: 'outro_test', DB_NAME: 'nassau_tickets' }),
      'outro_test',
    )
    assert.throws(
      () => resolverNomeBancoDeTeste({ DB_TEST_NAME: 'nassau_tickets', DB_NAME: 'nassau_tickets' }),
      /banco principal da aplicacao/,
    )
    assert.throws(
      () => resolverNomeBancoDeTeste({ DB_TEST_NAME: 'producao', DB_NAME: 'nassau_tickets' }),
      /nao contem o marcador "_test"/,
    )
  })

  it('deve resolver um banco separado para a suite de concorrencia', () => {
    assert.equal(
      resolverNomeBancoConcorrencia({}),
      'nassau_tickets_test_concorrencia',
    )
    assert.equal(
      resolverNomeBancoConcorrencia({ DB_TEST_CONCORRENCIA_NAME: 'outro_test_concorrencia' }),
      'outro_test_concorrencia',
    )
    assert.throws(
      () => resolverNomeBancoConcorrencia({ DB_TEST_CONCORRENCIA_NAME: 'nassau_tickets' }),
      /banco principal da aplicacao|reservado do MySQL/,
    )
  })
})

describe('Isolamento entre as suites MySQL', () => {
  it('deve resolver bancos distintos por padrao', () => {
    const { integracao, concorrencia } = validarBancosDeTesteDistintos({})
    assert.equal(integracao, 'nassau_tickets_test')
    assert.equal(concorrencia, 'nassau_tickets_test_concorrencia')
    assert.notEqual(integracao, concorrencia)
  })

  it('deve recusar configuracao em que as duas suites usam o mesmo banco', () => {
    assert.throws(
      () =>
        validarBancosDeTesteDistintos({
          DB_TEST_NAME: 'nassau_tickets_test',
          DB_TEST_CONCORRENCIA_NAME: 'nassau_tickets_test',
        }),
      /bancos diferentes/,
    )
  })

  it('deve recusar nomes invalidos antes de qualquer conexao', () => {
    assert.throws(
      () => validarBancosDeTesteDistintos({ DB_TEST_NAME: 'nassau_tickets' }),
      /banco principal da aplicacao/,
    )
    assert.throws(
      () => validarBancosDeTesteDistintos({ DB_TEST_CONCORRENCIA_NAME: 'producao' }),
      /nao contem o marcador "_test"/,
    )
  })
})

describe('Credenciais exclusivas dos testes MySQL', () => {
  it('deve exigir um usuario de teste configurado', () => {
    assert.throws(() => resolverCredenciaisBancoTeste({}), /DB_TEST_USER/)
    assert.throws(() => resolverCredenciaisBancoTeste({ DB_TEST_USER: '  ' }), /DB_TEST_USER/)
  })

  it('deve recusar o usuario root', () => {
    assert.throws(
      () => resolverCredenciaisBancoTeste({ DB_TEST_USER: 'root' }),
      /root nao pode ser usado/,
    )
    assert.throws(
      () => resolverCredenciaisBancoTeste({ DB_TEST_USER: 'ROOT' }),
      /root nao pode ser usado/,
    )
  })

  it('deve recusar o usuario da aplicacao', () => {
    assert.throws(
      () =>
        resolverCredenciaisBancoTeste({
          DB_USER: 'nassau_tickets',
          DB_TEST_USER: 'nassau_tickets',
        }),
      /exclusivas/,
    )
  })

  it('deve resolver as credenciais de teste sem reaproveitar a senha da aplicacao', () => {
    const credenciais = resolverCredenciaisBancoTeste({
      DB_HOST: 'localhost',
      DB_PORT: 3306,
      DB_USER: 'nassau_tickets',
      DB_PASSWORD: 'senha-aplicacao',
      DB_TEST_USER: 'nassau_tickets_test',
      DB_TEST_PASSWORD: 'senha-teste',
    })

    assert.equal(credenciais.user, 'nassau_tickets_test')
    assert.equal(credenciais.password, 'senha-teste')
    assert.equal(credenciais.host, 'localhost')
    assert.equal(credenciais.port, 3306)
  })

  it('deve rejeitar porta de teste invalida', () => {
    assert.throws(
      () => resolverCredenciaisBancoTeste({ DB_TEST_USER: 'teste', DB_TEST_PORT: 'abc' }),
      /Porta de teste invalida/,
    )
  })
})

describe('Privilegios do usuario de teste', () => {
  it('deve aceitar concessoes limitadas aos bancos de teste', () => {
    const analise = analisarConcessoes(
      [
        "GRANT ALL PRIVILEGES ON `nassau_tickets_test`.* TO `nassau_tickets_test`@`localhost`",
        "GRANT ALL PRIVILEGES ON `nassau_tickets_test_concorrencia`.* TO `nassau_tickets_test`@`localhost`",
      ],
      { bancoPrincipal: 'nassau_tickets' },
    )
    assert.equal(analise.ok, true)
    assert.equal(analise.problemas.length, 0)
  })

  it('deve rejeitar privilegios globais', () => {
    const analise = analisarConcessoes(
      ["GRANT ALL PRIVILEGES ON *.* TO `nassau_tickets_test`@`localhost`"],
      { bancoPrincipal: 'nassau_tickets' },
    )
    assert.equal(analise.ok, false)
    assert.match(analise.problemas[0], /GLOBAIS/)
  })

  it('deve rejeitar privilegios sobre o banco principal da aplicacao', () => {
    const analise = analisarConcessoes(
      ["GRANT ALL PRIVILEGES ON `nassau_tickets`.* TO `nassau_tickets_test`@`localhost`"],
      { bancoPrincipal: 'nassau_tickets' },
    )
    assert.equal(analise.ok, false)
    assert.match(analise.problemas[0], /banco principal/)
  })

  it('deve aceitar o grant padrao USAGE sem privilegios globais efetivos', () => {
    const analise = analisarConcessoes(
      [
        "GRANT USAGE ON *.* TO `nassau_tickets_test`@`localhost`",
        "GRANT ALL PRIVILEGES ON `nassau_tickets_test`.* TO `nassau_tickets_test`@`localhost`",
      ],
      { bancoPrincipal: 'nassau_tickets' },
    )
    assert.equal(analise.ok, true)
  })

  it('deve analisar linhas retornadas por SHOW GRANTS (objetos)', () => {
    const analise = analisarConcessoes(
      [{ Grants: 'GRANT SELECT ON `nassau_tickets_test`.* TO `x`@`localhost`' }],
      { bancoPrincipal: 'nassau_tickets' },
    )
    assert.equal(analise.ok, true)
  })
})
