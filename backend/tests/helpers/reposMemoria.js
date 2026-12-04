/**
 * Repositorios em memoria usados exclusivamente pelos testes de regressao do
 * Dev 2 (`tests/integracao-dev2.test.js`).
 *
 * Reproduzem o **contrato** dos repositorios reais (`ticketRepository` e
 * `expedienteRepository`) para validar a integracao entre os modulos oficiais
 * de dominio (`src/domain/*.mjs`) e os servicos do backend:
 *
 *  - `reservarProximaSenha` recebe e utiliza `resolverOrdemDeBusca` (a ordem
 *    oficial vinda do modulo de prioridade), ignorando qualquer preferencia
 *    enviada pelo cliente;
 *  - `ultimo_tipo_chamado` e persistido em um estado compartilhado que
 *    representa a tabela `expediente_diario`, permitindo simular o
 *    reinicio do backend (a prioridade deve sobreviver);
 *  - as transicoes de estado respeitam a maquina de estados oficial.
 *
 * ATENCAO: repositorios em memoria NAO provam concorrencia real.
 * A concorrencia com MySQL 8 e conexoes distintas e validada em
 * `tests/mysql-concorrencia.test.js`.
 */

import { ESTADOS } from '../../src/domain/estados.mjs'

const ESTADOS_ATIVOS = [ESTADOS.CHAMADA, ESTADOS.CHAMADA_NOVAMENTE, ESTADOS.EM_ATENDIMENTO]

/**
 * Cria o conjunto de repositorios em memoria.
 *
 * @param {Object} [opcoes]
 * @param {string} [opcoes.dataReferencia='2026-11-27'] - Data de referencia do dia.
 * @returns {Object} Repositorios e estado compartilhado.
 */
export function criarRepositoriosMemoria({ dataReferencia = '2026-11-27' } = {}) {
  const senhas = []
  const auditoria = []
  const usuarios = [
    { id: 1, nome: 'Gestor', login: 'gestor', perfil: 'gestor', ativo: 1 },
    { id: 2, nome: 'Atendente 01', login: 'atendente1', perfil: 'atendente', ativo: 1 },
    { id: 3, nome: 'Atendente 02', login: 'atendente2', perfil: 'atendente', ativo: 1 },
  ]
  const guiches = [
    { id: 1, numero: 1, descricao: 'G01', ativo: 1, atendente_atual_id: null },
    { id: 2, numero: 2, descricao: 'G02', ativo: 1, atendente_atual_id: null },
    { id: 3, numero: 3, descricao: 'G03', ativo: 1, atendente_atual_id: null },
  ]

  /**
   * Estado persistente compartilhado (equivalente a tabela `expediente_diario`).
   * Fica fora dos repositorios para permitir simular o reinicio do backend.
   */
  const expedientes = new Map()

  function garantirDia(ref) {
    if (!expedientes.has(ref)) {
      expedientes.set(ref, {
        data_referencia: ref,
        encerrado_manualmente: 0,
        encerrado_em: null,
        encerrado_por: null,
        reaberto_em: null,
        reaberto_por: null,
        ultimo_tipo_chamado: null,
      })
    }
    return expedientes.get(ref)
  }

  function clonarSenha(s) {
    return s ? { ...s } : null
  }

  const auditRepo = {
    async registrarEvento(evento) {
      const registro = {
        id: auditoria.length + 1,
        usuario_id: evento.usuarioId ?? null,
        senha_id: evento.senhaId ?? null,
        guiche_id: evento.guicheId ?? null,
        acao: evento.acao,
        detalhes: evento.detalhes ?? null,
        criado_em: new Date().toISOString(),
      }
      auditoria.push(registro)
      return registro.id
    },
    async listarEventos({ acao = null } = {}) {
      return auditoria
        .filter((e) => !acao || e.acao === acao)
        .slice()
        .reverse()
    },
  }

  const ticketRepo = {
    async createTicket({ tipo, status = ESTADOS.AGUARDANDO, dataReferencia: ref = dataReferencia }) {
      const mesmoDiaETipo = senhas.filter(
        (s) => s.data_referencia === ref && s.tipo === tipo,
      )
      const sequencial = mesmoDiaETipo.length + 1
      const [ano, mes, dia] = ref.split('-')
      const codigo = `${ano.slice(-2)}${mes}${dia}-${tipo}${String(sequencial).padStart(3, '0')}`
      const senha = {
        id: senhas.length + 1,
        codigo,
        tipo,
        data_referencia: ref,
        sequencial,
        status,
        guiche_id: null,
        atendente_id: null,
        emitida_em: new Date().toISOString(),
        primeira_chamada_em: null,
        segunda_chamada_em: null,
        inicio_atendimento_em: null,
        fim_atendimento_em: null,
        tempo_atendimento_segundos: null,
      }
      senhas.push(senha)
      return clonarSenha(senha)
    },

    async findById(id) {
      return clonarSenha(senhas.find((s) => s.id === Number(id)))
    },

    async list({ status = null, tipo = null } = {}) {
      return senhas
        .filter((s) => (!status || s.status === status) && (!tipo || s.tipo === tipo))
        .map(clonarSenha)
    },

    async consultarFila({ tipo = null } = {}) {
      return senhas
        .filter(
          (s) =>
            s.status === ESTADOS.AGUARDANDO &&
            s.data_referencia === dataReferencia &&
            (!tipo || s.tipo === tipo),
        )
        .map(clonarSenha)
    },

    async contarFilaPorTipo() {
      const contagem = { SP: 0, SG: 0, SE: 0, total: 0 }
      for (const s of senhas) {
        if (s.status === ESTADOS.AGUARDANDO) {
          contagem[s.tipo] += 1
          contagem.total += 1
        }
      }
      return contagem
    },

    async buscarUltimaChamada() {
      const chamadas = senhas.filter((s) => s.primeira_chamada_em !== null)
      return clonarSenha(chamadas[chamadas.length - 1])
    },

    async listPainelChamadas({ limit = 5 } = {}) {
      return senhas
        .filter((s) => s.primeira_chamada_em !== null)
        .slice(-limit)
        .reverse()
        .map(clonarSenha)
    },

    /**
     * Reproduz o contrato do `ticketRepository.reservarProximaSenha`:
     * a ordem de busca vem do modulo oficial (injetado pelo servico) e o
     * ultimo tipo chamado e persistido no estado compartilhado.
     */
    async reservarProximaSenha({ guicheId, atendenteId, resolverOrdemDeBusca }) {
      const exp = garantirDia(dataReferencia)
      if (exp.encerrado_manualmente) return { error: 'EXPEDIENTE_ENCERRADO' }

      const guiche = guiches.find(
        (g) => g.id === Number(guicheId) || g.numero === Number(guicheId),
      )
      if (!guiche) return { error: 'GUICHE_NOT_FOUND' }
      if (!guiche.ativo) return { error: 'GUICHE_INACTIVE' }
      if (guiche.atendente_atual_id && guiche.atendente_atual_id !== Number(atendenteId)) {
        return { error: 'GUICHE_OCCUPIED_BY_OTHER' }
      }

      const ativa = senhas.find(
        (s) => s.guiche_id === guiche.id && ESTADOS_ATIVOS.includes(s.status),
      )
      if (ativa) return { error: 'GUICHE_HAS_ACTIVE_TICKET' }

      const ordem = resolverOrdemDeBusca(exp.ultimo_tipo_chamado ?? null)
      const fila = senhas
        .filter((s) => s.status === ESTADOS.AGUARDANDO && s.data_referencia === dataReferencia)
        .sort((a, b) => a.emitida_em.localeCompare(b.emitida_em) || a.id - b.id)

      let alvo = null
      for (const tipo of ordem) {
        alvo = fila.find((s) => s.tipo === tipo)
        if (alvo) break
      }
      if (!alvo) return { error: 'EMPTY_QUEUE' }

      alvo.status = ESTADOS.CHAMADA
      alvo.guiche_id = guiche.id
      alvo.atendente_id = Number(atendenteId)
      alvo.primeira_chamada_em = new Date().toISOString()
      exp.ultimo_tipo_chamado = alvo.tipo

      return { error: null, senha: clonarSenha(alvo) }
    },

    async reservarSenhaPorId({ senhaId, guicheId, atendenteId }) {
      const exp = garantirDia(dataReferencia)
      if (exp.encerrado_manualmente) return { error: 'EXPEDIENTE_ENCERRADO' }

      const alvo = senhas.find((s) => s.id === Number(senhaId))
      if (!alvo) return { error: 'TICKET_NOT_FOUND' }
      if (alvo.status !== ESTADOS.AGUARDANDO) return { error: 'TICKET_NOT_AVAILABLE' }

      const guiche = guiches.find((g) => g.id === Number(guicheId))
      if (!guiche) return { error: 'GUICHE_NOT_FOUND' }
      if (!guiche.ativo) return { error: 'GUICHE_INACTIVE' }

      const ativa = senhas.find(
        (s) => s.guiche_id === guiche.id && ESTADOS_ATIVOS.includes(s.status),
      )
      if (ativa) return { error: 'GUICHE_HAS_ACTIVE_TICKET' }

      alvo.status = ESTADOS.CHAMADA
      alvo.guiche_id = guiche.id
      alvo.atendente_id = Number(atendenteId)
      alvo.primeira_chamada_em = new Date().toISOString()
      exp.ultimo_tipo_chamado = alvo.tipo

      return { error: null, senha: clonarSenha(alvo) }
    },

    async registrarSegundaChamada({ senhaId }) {
      const alvo = senhas.find((s) => s.id === Number(senhaId))
      if (!alvo) return { error: 'TICKET_NOT_FOUND' }
      if (alvo.status !== ESTADOS.CHAMADA) return { error: 'INVALID_TRANSITION' }
      alvo.status = ESTADOS.CHAMADA_NOVAMENTE
      alvo.segunda_chamada_em = new Date().toISOString()
      return { error: null, senha: clonarSenha(alvo) }
    },

    async iniciarAtendimento({ senhaId, atendenteId }) {
      const alvo = senhas.find((s) => s.id === Number(senhaId))
      if (!alvo) return { error: 'TICKET_NOT_FOUND' }
      if (![ESTADOS.CHAMADA, ESTADOS.CHAMADA_NOVAMENTE].includes(alvo.status)) {
        return { error: 'INVALID_TRANSITION' }
      }
      alvo.status = ESTADOS.EM_ATENDIMENTO
      alvo.atendente_id = Number(atendenteId)
      alvo.inicio_atendimento_em = new Date().toISOString()
      return { error: null, senha: clonarSenha(alvo) }
    },

    async finalizarAtendimento({ senhaId }) {
      const alvo = senhas.find((s) => s.id === Number(senhaId))
      if (!alvo) return { error: 'TICKET_NOT_FOUND' }
      if (alvo.status !== ESTADOS.EM_ATENDIMENTO) return { error: 'INVALID_TRANSITION' }
      alvo.status = ESTADOS.ATENDIDA
      alvo.fim_atendimento_em = new Date().toISOString()
      alvo.tempo_atendimento_segundos = 60
      return { error: null, senha: clonarSenha(alvo) }
    },

    async registrarNaoCompareceu({ senhaId }) {
      const alvo = senhas.find((s) => s.id === Number(senhaId))
      if (!alvo) return { error: 'TICKET_NOT_FOUND' }
      if (alvo.status !== ESTADOS.CHAMADA_NOVAMENTE) return { error: 'INVALID_TRANSITION' }
      alvo.status = ESTADOS.NAO_COMPARECEU
      alvo.fim_atendimento_em = new Date().toISOString()
      return { error: null, senha: clonarSenha(alvo) }
    },

    async descartarSenhasPendentes({ dataReferencia: ref = dataReferencia } = {}) {
      let descartadas = 0
      for (const s of senhas) {
        if (s.data_referencia === ref && s.status === ESTADOS.AGUARDANDO) {
          s.status = ESTADOS.DESCARTADA
          s.fim_atendimento_em = new Date().toISOString()
          descartadas += 1
        }
      }
      return { dataReferencia: ref, descartadas }
    },

    async updateById(id, fields) {
      const alvo = senhas.find((s) => s.id === Number(id))
      if (!alvo) return null
      if (fields.status !== undefined) alvo.status = fields.status
      if (fields.guicheId !== undefined) alvo.guiche_id = fields.guicheId
      if (fields.atendenteId !== undefined) alvo.atendente_id = fields.atendenteId
      return clonarSenha(alvo)
    },
  }

  const expedienteRepo = {
    async getOrCreateDia(ref = null) {
      return { ...garantirDia(ref || dataReferencia) }
    },
    async encerrarDia({ dataReferencia: ref = null, usuarioId = null } = {}) {
      const dia = ref || dataReferencia
      const exp = garantirDia(dia)
      if (exp.encerrado_manualmente) return { error: 'ALREADY_CLOSED' }
      exp.encerrado_manualmente = 1
      exp.encerrado_em = new Date().toISOString()
      exp.encerrado_por = usuarioId
      const descartadas = await ticketRepo.descartarSenhasPendentes({ dataReferencia: dia })
      return { error: null, expediente: { ...exp }, descartadas: descartadas.descartadas }
    },
    async reabrirDia({ dataReferencia: ref = null, usuarioId = null } = {}) {
      const dia = ref || dataReferencia
      const exp = garantirDia(dia)
      if (!exp.encerrado_manualmente) return { error: 'NOT_CLOSED' }
      exp.encerrado_manualmente = 0
      exp.reaberto_em = new Date().toISOString()
      exp.reaberto_por = usuarioId
      return { error: null, expediente: { ...exp } }
    },
  }

  const userRepo = {
    async findById(id) {
      return usuarios.find((u) => u.id === Number(id)) || null
    },
    async findAuthByLogin(login) {
      return usuarios.find((u) => u.login === login) || null
    },
  }

  return {
    usuarios,
    guiches,
    senhas,
    auditoria,
    expedientes,
    garantirDia,
    auditRepo,
    ticketRepo,
    expedienteRepo,
    userRepo,
  }
}
