/**
 * Testes de regressao da INTEGRACAO entre os modulos oficiais de dominio do
 * Dev 2 (`src/domain/*.mjs`) e o backend real (servicos + repositorios).
 *
 * Escopo coberto:
 *  - Adaptador de dominio: usa as regras oficiais e nao possui fallback.
 *  - Maquina de estados aplicada pelos servicos (RN14, RN15, RN17, RN18, RN20).
 *  - Expediente: limites 06h59/07h00/16h59/17h00, bloqueio de emissoes e
 *    chamadas, conclusao apos 17h, encerramento/reabertura (RN19-RN21, RN28, RN29).
 *  - Prioridade: alternancia SP -> SE/SG, preferencia de SE sobre SG, FIFO,
 *    fila vazia, controle global entre guiches e persistencia apos reinicio
 *    do backend (RN04-RN08, RN27, RN28).
 *  - Fuso America/Recife aplicado a data de referencia do dia (RN03).
 *
 * Todos os horarios sao INJETADOS (`createDomainIntegrations({ agora })`),
 * sem alterar o relogio do computador.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ESTADOS } from '../src/domain/estados.mjs'
import { ordemDeBusca, prefixoDia } from '../src/domain/prioridade.mjs'
import { ControleExpediente, FUSO_HORARIO } from '../src/domain/expediente.mjs'
import { formatarDataReferencia } from '../src/repositories/ticketRepository.js'
import {
  createDomainIntegrations,
  domainIntegrations,
} from '../src/services/domainAdapter.js'
import { createExpedienteService } from '../src/services/expedienteService.js'
import { createTicketService } from '../src/services/ticketService.js'
import { criarRepositoriosMemoria } from './helpers/reposMemoria.js'

const GESTOR = { id: 1, perfil: 'gestor' }
const ATENDENTE_1 = { id: 2, perfil: 'atendente' }
const ATENDENTE_2 = { id: 3, perfil: 'atendente' }

/** Constroi um `Date` com offset fixo de -03:00 (America/Recife no horario de verao). */
function recife(iso) {
  return new Date(iso)
}

/**
 * Normaliza o parametro `agora` para a forma `() => Date` esperada por
 * `createDomainIntegrations`, aceitando tanto uma data fixa quanto uma funcao.
 */
function normalizarAgora(agora) {
  if (!agora) return undefined
  if (typeof agora === 'function') return agora
  return () => agora
}

/**
 * Cria o conjunto (servico de senhas + servico de expediente) com um horario
 * simulado e repositorios em memoria.
 */
function montarCenario({ agora, dataReferencia = '2026-11-27', comExpediente = false } = {}) {
  const repos = criarRepositoriosMemoria({ dataReferencia })
  const domain = createDomainIntegrations({ agora: normalizarAgora(agora) })
  const expedienteService = comExpediente
    ? createExpedienteService({
        expedientes: repos.expedienteRepo,
        audit: repos.auditRepo,
        domainExpediente: domain.controleExpediente,
      })
    : null

  const ticketService = createTicketService({
    tickets: repos.ticketRepo,
    audit: repos.auditRepo,
    expedientes: expedienteService,
    domain,
  })

  return { ...repos, domain, ticketService, expedienteService }
}

// ---------------------------------------------------------------------------
// 1. Adaptador de dominio — integracao oficial e ausencia de bypass
// ---------------------------------------------------------------------------

describe('Adaptador de dominio — integracao oficial sem fallback', () => {
  it('deve expor as regras oficiais dos modulos do Dev 2', () => {
    assert.equal(typeof domainIntegrations.podeTransitar, 'function')
    assert.equal(typeof domainIntegrations.ordemDeBusca, 'function')
    assert.ok(domainIntegrations.controleExpediente instanceof ControleExpediente)
    assert.equal(domainIntegrations.FUSO_HORARIO, FUSO_HORARIO)
    assert.equal(domainIntegrations.FUSO_HORARIO, 'America/Recife')
  })

  it('deve usar a ordem de busca oficial (RN04-RN08) e nao uma copia local', () => {
    assert.deepEqual(domainIntegrations.ordemDeBusca(null), ['SP', 'SE', 'SG'])
    assert.deepEqual(domainIntegrations.ordemDeBusca('SE'), ['SP', 'SE', 'SG'])
    assert.deepEqual(domainIntegrations.ordemDeBusca('SG'), ['SP', 'SE', 'SG'])
    assert.deepEqual(domainIntegrations.ordemDeBusca('SP'), ['SE', 'SG', 'SP'])
    assert.deepEqual(domainIntegrations.ordemDeBusca(null), ordemDeBusca(null))
  })

  it('deve recusar a criacao do servico quando as regras oficiais nao sao fornecidas', () => {
    // Sem `podeTransitar`/`ordemDeBusca` o servico DEVE falhar: nao pode existir
    // uma copia paralela das regras capable de contornar a maquina de estados.
    assert.throws(
      () => createTicketService({ domain: {} }),
      /regras oficiais do Dev 2 sao obrigatorias/,
    )
    assert.throws(
      () => createTicketService({ domain: { podeTransitar: () => true } }),
      /regras oficiais do Dev 2 sao obrigatorias/,
    )
  })

  it('deve expor as regras de expediente oficiais com horario injetavel', () => {
    const domain = createDomainIntegrations({ agora: () => recife('2026-11-27T10:00:00-03:00') })
    assert.deepEqual(domain.verificarExpedienteAberto(), { aberto: true, motivo: null })
    assert.deepEqual(domain.verificarExpedientePodeEmitir(), { permitido: true, motivo: null })
    assert.deepEqual(domain.verificarExpedientePodeChamar(), { permitido: true, motivo: null })
  })
})

// ---------------------------------------------------------------------------
// 2. Maquina de estados aplicada pelos servicos
// ---------------------------------------------------------------------------

describe('Maquina de estados aplicada pelos servicos do backend', () => {
  async function comSenhaAguardando() {
    const cenario = montarCenario({ agora: recife('2026-11-27T10:00:00-03:00') })
    const emitida = await cenario.ticketService.emitirSenha({ tipo: 'SP' })
    return { ...cenario, senha: emitida }
  }

  it('deve permitir a primeira chamada (AGUARDANDO -> CHAMADA)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    const atualizada = await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA', guicheId: 1 },
      ATENDENTE_1,
    )
    assert.equal(atualizada.status, ESTADOS.CHAMADA)
  })

  it('deve permitir a segunda chamada (CHAMADA -> CHAMADA_NOVAMENTE)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA', guicheId: 1 },
      ATENDENTE_1,
    )
    const atualizada = await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA_NOVAMENTE' },
      ATENDENTE_1,
    )
    assert.equal(atualizada.status, ESTADOS.CHAMADA_NOVAMENTE)
  })

  it('deve permitir iniciar e finalizar o atendimento (CHAMADA -> EM_ATENDIMENTO -> ATENDIDA)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA', guicheId: 1 },
      ATENDENTE_1,
    )
    const emAtendimento = await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'EM_ATENDIMENTO' },
      ATENDENTE_1,
    )
    assert.equal(emAtendimento.status, ESTADOS.EM_ATENDIMENTO)

    const atendida = await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'ATENDIDA' },
      ATENDENTE_1,
    )
    assert.equal(atendida.status, ESTADOS.ATENDIDA)
  })

  it('deve rejeitar a terceira chamada (CHAMADA_NOVAMENTE -> CHAMADA_NOVAMENTE)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA', guicheId: 1 },
      ATENDENTE_1,
    )
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA_NOVAMENTE' },
      ATENDENTE_1,
    )
    await assert.rejects(
      () =>
        ticketService.atualizarStatusPersistencia(
          senha.id,
          { status: 'CHAMADA_NOVAMENTE' },
          ATENDENTE_1,
        ),
      (erro) => erro.code === 'INVALID_TRANSITION',
    )
  })

  it('deve rejeitar pular estados obrigatorios (AGUARDANDO -> ATENDIDA)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await assert.rejects(
      () =>
        ticketService.atualizarStatusPersistencia(
          senha.id,
          { status: 'ATENDIDA' },
          ATENDENTE_1,
        ),
      (erro) => erro.code === 'INVALID_TRANSITION',
    )
  })

  it('deve rejeitar registrar nao comparecimento sem a segunda chamada (AGUARDANDO -> NAO_COMPARECEU)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await assert.rejects(
      () =>
        ticketService.atualizarStatusPersistencia(
          senha.id,
          { status: 'NAO_COMPARECEU' },
          ATENDENTE_1,
        ),
      (erro) => erro.code === 'INVALID_TRANSITION',
    )
  })

  it('deve rejeitar retornar uma senha ja finalizada (ATENDIDA -> EM_ATENDIMENTO)', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'CHAMADA', guicheId: 1 },
      ATENDENTE_1,
    )
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'EM_ATENDIMENTO' },
      ATENDENTE_1,
    )
    await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'ATENDIDA' },
      ATENDENTE_1,
    )
    await assert.rejects(
      () =>
        ticketService.atualizarStatusPersistencia(
          senha.id,
          { status: 'EM_ATENDIMENTO' },
          ATENDENTE_1,
        ),
      (erro) => erro.code === 'INVALID_TRANSITION',
    )
  })

  it('deve rejeitar chamada em guiche ocupado (RN18)', async () => {
    const { ticketService } = await comSenhaAguardando()
    const primeira = await ticketService.emitirSenha({ tipo: 'SG' })
    await ticketService.reservarProximaSenha({ guicheId: 1, atendenteId: ATENDENTE_1.id })

    await assert.rejects(
      () => ticketService.reservarSenhaPorId({
        senhaId: primeira.id,
        guicheId: 1,
        atendenteId: ATENDENTE_1.id,
      }),
      (erro) => erro.code === 'CONFLICT' && /ja possui uma senha em atendimento/.test(erro.message),
    )
  })

  it('deve permitir o descarte apenas pelo gestor', async () => {
    const { ticketService, senha } = await comSenhaAguardando()
    await assert.rejects(
      () =>
        ticketService.atualizarStatusPersistencia(
          senha.id,
          { status: 'DESCARTADA' },
          ATENDENTE_1,
        ),
      (erro) => erro.code === 'FORBIDDEN',
    )

    const descartada = await ticketService.atualizarStatusPersistencia(
      senha.id,
      { status: 'DESCARTADA' },
      GESTOR,
    )
    assert.equal(descartada.status, ESTADOS.DESCARTADA)
  })
})

// ---------------------------------------------------------------------------
// 3. Expediente (RN19, RN20, RN21, RN28, RN29)
// ---------------------------------------------------------------------------

describe('Expediente — horario oficial, encerramento manual e virada do dia', () => {
  const cenarios = [
    { hora: '2026-11-27T06:59:00-03:00', aberto: false },
    { hora: '2026-11-27T07:00:00-03:00', aberto: true },
    { hora: '2026-11-27T16:59:00-03:00', aberto: true },
    { hora: '2026-11-27T17:00:00-03:00', aberto: false },
  ]

  for (const { hora, aberto } of cenarios) {
    it(`deve considerar o expediente ${aberto ? 'aberto' : 'fechado'} as ${hora.slice(11, 16)} (RN19)`, () => {
      const domain = createDomainIntegrations({ agora: () => recife(hora) })
      const { aberto: situacao } = domain.verificarExpedienteAberto()
      assert.equal(situacao, aberto)
      assert.equal(domain.verificarExpedientePodeEmitir().permitido, aberto)
      assert.equal(domain.verificarExpedientePodeChamar().permitido, aberto)
    })
  }

  it('deve bloquear a emissao fora do horario de expediente (RN19)', async () => {
    const { ticketService } = montarCenario({ agora: recife('2026-11-27T06:59:00-03:00') })
    await assert.rejects(
      () => ticketService.emitirSenha({ tipo: 'SP' }),
      (erro) => erro.code === 'EXPEDIENTE_ENCERRADO',
    )
  })

  it('deve bloquear a chamada de nova senha fora do horario de expediente (RN19)', async () => {
    const agora = { valor: recife('2026-11-27T07:00:00-03:00') }
    const cenario = montarCenario({ agora: () => agora.valor })
    const servico = createTicketService({
      tickets: cenario.ticketRepo,
      audit: cenario.auditRepo,
      domain: cenario.domain,
    })
    await servico.emitirSenha({ tipo: 'SP' })

    // Antes das 07h nenhuma nova chamada e permitida.
    agora.valor = recife('2026-11-27T06:59:00-03:00')
    await assert.rejects(
      () => servico.reservarProximaSenha({ guicheId: 1, atendenteId: ATENDENTE_1.id }),
      (erro) => erro.code === 'EXPEDIENTE_ENCERRADO',
    )
  })

  it('deve permitir concluir atendimento iniciado antes do fim do expediente (RN20)', async () => {
    const agora = { valor: recife('2026-11-27T16:59:00-03:00') }
    const cenario = montarCenario({ agora: () => agora.valor })
    const domain = createDomainIntegrations({ agora: () => agora.valor })
    const servico = createTicketService({
      tickets: cenario.ticketRepo,
      audit: cenario.auditRepo,
      domain,
    })

    const senha = await servico.emitirSenha({ tipo: 'SP' })
    await servico.reservarProximaSenha({ guicheId: 1, atendenteId: ATENDENTE_1.id })
    await servico.iniciarAtendimento({ senhaId: senha.id, atendenteId: ATENDENTE_1.id })

    // Agora sao 17h30: o atendimento em andamento pode ser concluido.
    agora.valor = recife('2026-11-27T17:30:00-03:00')
    const finalizada = await servico.finalizarAtendimento({
      senhaId: senha.id,
      atendenteId: ATENDENTE_1.id,
    })
    assert.equal(finalizada.status, ESTADOS.ATENDIDA)
  })

  it('deve bloquear novas emissoes e chamadas apos encerramento manual (RN29)', async () => {
    const cenario = montarCenario({
      agora: recife('2026-11-27T10:00:00-03:00'),
      comExpediente: true,
    })
    await cenario.ticketService.emitirSenha({ tipo: 'SP' })
    await cenario.expedienteService.encerrarExpediente({ actor: GESTOR })

    await assert.rejects(
      () => cenario.ticketService.emitirSenha({ tipo: 'SG' }),
      (erro) => erro.code === 'EXPEDIENTE_ENCERRADO',
    )
    await assert.rejects(
      () => cenario.ticketService.reservarProximaSenha({ guicheId: 1, atendenteId: ATENDENTE_1.id }),
      (erro) => erro.code === 'EXPEDIENTE_ENCERRADO',
    )
  })

  it('deve rejeitar a emissao quando o repositorio confirma o encerramento dentro da transacao (RN29)', async () => {
    // O repositorio revalida o encerramento DENTRO da transacao que cria a
    // senha (mesmo lock de linha usado pelo encerramento manual). O servico
    // precisa traduzir essa rejeicao em 409 EXPEDIENTE_ENCERRADO e nao emitir
    // a senha.
    const cenario = montarCenario({ agora: recife('2026-11-27T10:00:00-03:00') })
    const tickets = {
      ...cenario.ticketRepo,
      createTicket: async () => ({ error: 'EXPEDIENTE_ENCERRADO' }),
    }
    const servico = createTicketService({
      tickets,
      audit: cenario.auditRepo,
      domain: cenario.domain,
    })

    await assert.rejects(
      () => servico.emitirSenha({ tipo: 'SP' }),
      (erro) => erro.code === 'EXPEDIENTE_ENCERRADO',
    )

    const senhas = await cenario.ticketRepo.list({})
    assert.equal(senhas.length, 0, 'nenhuma senha pode ser emitida')
    const eventos = await cenario.auditRepo.listarEventos({ acao: 'SENHA_EMITIDA' })
    assert.equal(eventos.length, 0, 'nao deve auditar uma emissao bloqueada')
  })

  it('deve descartar as senhas aguardando no encerramento do expediente (RN21)', async () => {
    const cenario = montarCenario({
      agora: recife('2026-11-27T10:00:00-03:00'),
      comExpediente: true,
    })
    await cenario.ticketService.emitirSenha({ tipo: 'SP' })
    await cenario.ticketService.emitirSenha({ tipo: 'SG' })
    const resultado = await cenario.expedienteService.encerrarExpediente({ actor: GESTOR })
    assert.equal(resultado.descartadas, 2)
    assert.equal(resultado.expedienteAberto, false)

    const restantes = await cenario.ticketRepo.list({ status: ESTADOS.AGUARDANDO })
    assert.equal(restantes.length, 0)
    const descartadas = await cenario.ticketRepo.list({ status: ESTADOS.DESCARTADA })
    assert.equal(descartadas.length, 2)
  })

  it('deve reabrir o expediente dentro do horario permitido (RN29)', async () => {
    const cenario = montarCenario({
      agora: recife('2026-11-27T10:00:00-03:00'),
      comExpediente: true,
    })
    await cenario.expedienteService.encerrarExpediente({ actor: GESTOR })
    const reaberto = await cenario.expedienteService.reabrirExpediente({ actor: GESTOR })
    assert.equal(reaberto.expedienteAberto, true)
    assert.equal(reaberto.encerradoManualmente, false)
  })

  it('nao deve reabrir o expediente como aberto fora do horario (RN19/RN29)', async () => {
    const agora = { valor: recife('2026-11-27T10:00:00-03:00') }
    const repos = criarRepositoriosMemoria({ dataReferencia: '2026-11-27' })
    const domain = createDomainIntegrations({ agora: () => agora.valor })
    const expedienteService = createExpedienteService({
      expedientes: repos.expedienteRepo,
      audit: repos.auditRepo,
      domainExpediente: domain.controleExpediente,
    })

    await expedienteService.encerrarExpediente({ actor: GESTOR })

    // Reabertura as 20h: o encerramento e desfeito, mas o horario oficial
    // continua valendo — o expediente NAO pode ser reportado como aberto.
    agora.valor = recife('2026-11-27T20:00:00-03:00')
    const reaberto = await expedienteService.reabrirExpediente({ actor: GESTOR })
    assert.equal(reaberto.encerradoManualmente, false)
    assert.equal(reaberto.expedienteAberto, false)
    assert.match(reaberto.motivoExpediente, /Fora do hor.rio de expediente/)
  })

  it('deve descartar senhas de dias anteriores na virada do dia (RN28)', () => {
    const diaAtual = '261128'
    const senhas = [
      { numero: '261127-SP001', status: ESTADOS.AGUARDANDO },
      { numero: '261128-SP001', status: ESTADOS.AGUARDANDO },
      { numero: '261127-SG002', status: ESTADOS.CHAMADA },
    ]
    const resultado = domainIntegrations.descartarSenhasDiasAnteriores(senhas, diaAtual)
    assert.equal(resultado.descartadas, 1)
    assert.equal(senhas[0].status, ESTADOS.DESCARTADA)
    assert.equal(senhas[1].status, ESTADOS.AGUARDANDO)
    // Senha ja chamada nao e descartada.
    assert.equal(senhas[2].status, ESTADOS.CHAMADA)
  })
})

// ---------------------------------------------------------------------------
// 4. Prioridade (RN04-RN08, RN27, RN28)
// ---------------------------------------------------------------------------

describe('Prioridade — alternancia oficial, FIFO, controle global e persistencia', () => {
  async function cenarioComFila({ agora = recife('2026-11-27T10:00:00-03:00') } = {}) {
    const cenario = montarCenario({ agora })
    return cenario
  }

  it('deve chamar SP primeiro mesmo com SG e SE emitidos antes (RN04/RN07)', async () => {
    const { ticketService } = await cenarioComFila()
    await ticketService.emitirSenha({ tipo: 'SG' })
    await ticketService.emitirSenha({ tipo: 'SE' })
    await ticketService.emitirSenha({ tipo: 'SP' })

    const chamada = await ticketService.reservarProximaSenha({
      guicheId: 1,
      atendenteId: ATENDENTE_1.id,
    })
    assert.equal(chamada.tipo, 'SP')
  })

  it('deve preferir SE sobre SG logo apos uma SP (RN05/RN06)', async () => {
    const { ticketService } = await cenarioComFila()
    await ticketService.emitirSenha({ tipo: 'SG' })
    await ticketService.emitirSenha({ tipo: 'SE' })
    await ticketService.emitirSenha({ tipo: 'SP' })

    await ticketService.reservarProximaSenha({ guicheId: 1, atendenteId: ATENDENTE_1.id })
    const segunda = await ticketService.reservarProximaSenha({
      guicheId: 2,
      atendenteId: ATENDENTE_2.id,
    })
    assert.equal(segunda.tipo, 'SE')
  })

  it('deve alternar SP -> SE/SG -> SP -> SE/SG (RN07)', async () => {
    const { ticketService } = await cenarioComFila()
    for (const tipo of ['SG', 'SE', 'SP', 'SG', 'SE', 'SP']) {
      await ticketService.emitirSenha({ tipo })
    }

    const tiposChamados = []
    for (const guiche of [1, 2, 3]) {
      const chamada = await ticketService.reservarProximaSenha({
        guicheId: guiche,
        atendenteId: ATENDENTE_1.id,
      })
      tiposChamados.push(chamada.tipo)
    }
    assert.deepEqual(tiposChamados, ['SP', 'SE', 'SP'])
  })

  it('deve respeitar a ordem FIFO dentro do mesmo tipo (RN08)', async () => {
    const { ticketService, ticketRepo } = await cenarioComFila()
    const primeira = await ticketService.emitirSenha({ tipo: 'SG' })
    const segunda = await ticketService.emitirSenha({ tipo: 'SG' })

    const chamada = await ticketService.reservarProximaSenha({
      guicheId: 1,
      atendenteId: ATENDENTE_1.id,
    })
    assert.equal(chamada.id, primeira.id)

    // Libera o guiche para a proxima chamada.
    await ticketService.iniciarAtendimento({
      senhaId: primeira.id,
      atendenteId: ATENDENTE_1.id,
    })
    await ticketService.finalizarAtendimento({
      senhaId: primeira.id,
      atendenteId: ATENDENTE_1.id,
    })
    const proxima = await ticketService.reservarProximaSenha({
      guicheId: 1,
      atendenteId: ATENDENTE_1.id,
    })
    assert.equal(proxima.id, segunda.id)
    assert.ok(ticketRepo)
  })

  it('deve devolver fila vazia quando nao ha senhas aguardando (RN08)', async () => {
    const { ticketService } = await cenarioComFila()
    await assert.rejects(
      () => ticketService.reservarProximaSenha({ guicheId: 1, atendenteId: ATENDENTE_1.id }),
      (erro) => erro.code === 'EMPTY_QUEUE',
    )
  })

  it('deve manter o controle de prioridade global entre guiches (RN27)', async () => {
    const { ticketService } = await cenarioComFila()
    await ticketService.emitirSenha({ tipo: 'SP' })
    await ticketService.emitirSenha({ tipo: 'SE' })
    await ticketService.emitirSenha({ tipo: 'SP' })

    const noGuiche1 = await ticketService.reservarProximaSenha({
      guicheId: 1,
      atendenteId: ATENDENTE_1.id,
    })
    const noGuiche2 = await ticketService.reservarProximaSenha({
      guicheId: 2,
      atendenteId: ATENDENTE_2.id,
    })

    assert.equal(noGuiche1.tipo, 'SP')
    assert.equal(noGuiche2.tipo, 'SE')
  })

  it('deve ignorar preferencia de tipo enviada pelo cliente (RN04-RN08)', async () => {
    const { ticketService } = await cenarioComFila()
    await ticketService.emitirSenha({ tipo: 'SG' })
    await ticketService.emitirSenha({ tipo: 'SP' })

    // `tiposPrioritarios` e um dado do cliente e nao pode influenciar a ordem.
    const chamada = await ticketService.reservarProximaSenha({
      guicheId: 1,
      atendenteId: ATENDENTE_1.id,
      tiposPrioritarios: ['SG'],
    })
    assert.equal(chamada.tipo, 'SP')
  })

  it('deve preservar a prioridade persistida apos o reinicio do backend (RN28)', async () => {
    const repos = criarRepositoriosMemoria({ dataReferencia: '2026-11-27' })
    const domain = createDomainIntegrations({ agora: () => recife('2026-11-27T10:00:00-03:00') })

    const antesDoReinicio = createTicketService({
      tickets: repos.ticketRepo,
      audit: repos.auditRepo,
      domain,
    })
    await antesDoReinicio.emitirSenha({ tipo: 'SP' })
    await antesDoReinicio.emitirSenha({ tipo: 'SE' })
    const primeira = await antesDoReinicio.reservarProximaSenha({
      guicheId: 1,
      atendenteId: ATENDENTE_1.id,
    })
    assert.equal(primeira.tipo, 'SP')

    // "Reinicio do backend": novo servico, mesmo estado persistido.
    const depoisDoReinicio = createTicketService({
      tickets: repos.ticketRepo,
      audit: repos.auditRepo,
      domain,
    })
    const segunda = await depoisDoReinicio.reservarProximaSenha({
      guicheId: 2,
      atendenteId: ATENDENTE_2.id,
    })
    assert.equal(segunda.tipo, 'SE')
  })
})

// ---------------------------------------------------------------------------
// 5. Fuso America/Recife (RN03)
// ---------------------------------------------------------------------------

describe('Fuso America/Recife aplicado a data de referencia', () => {
  it('deve calcular a data de referencia no fuso oficial, independente do fuso da maquina', () => {
    const tzOriginal = process.env.TZ
    try {
      // 02h30 UTC = 23h30 do dia anterior em Recife (UTC-3).
      const instante = recife('2026-12-03T02:30:00.000Z')
      for (const tz of ['UTC', 'America/New_York', 'Asia/Tokyo']) {
        process.env.TZ = tz
        assert.equal(
          formatarDataReferencia(instante),
          '2026-12-02',
          `divergencia com TZ=${tz}`,
        )
      }
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ
      else process.env.TZ = tzOriginal
    }
  })

  it('deve concordar com o prefixo de dia do modulo oficial de prioridade (RN03)', () => {
    const instante = recife('2026-12-03T02:30:00.000Z')
    const prefixoOficial = prefixoDia(instante)
    const dataBackend = formatarDataReferencia(instante)
    assert.equal(dataBackend.replace(/-/g, '').slice(2), prefixoOficial)
  })
})
