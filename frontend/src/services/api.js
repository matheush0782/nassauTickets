/*
 * Camada de comunicacao com o backend (API REST + JSON).
 *
 * - Se VITE_API_URL estiver definida (ex.: http://localhost:3001/api),
 *   todas as chamadas sao feitas via fetch para o backend real.
 * - Caso contrario, usa o simulador local (services/simulador.js),
 *   permitindo desenvolver e testar o frontend sem o backend.
 *
 * O contrato de cada rota esta documentado em docs/api-contract.md.
 *
 * Regras desta camada:
 *  - O backend responde no envelope { sucesso, dados, ... } e alguns
 *    endpoints repetem os mesmos campos na raiz (compatibilidade). As
 *    funcoes abaixo aceitam os dois formatos.
 *  - Erros HTTP viram `ErroApi` com `status` e `codigo` do backend.
 *  - Falhas de rede viram `ErroApi` com `offline = true`, para que as telas
 *    mantenham os ultimos dados validos e exibam o aviso de conexao.
 *  - Nenhuma regra de negocio e reimplementada aqui: prioridade, estados e
 *    bloqueios do expediente sao decididos pelo backend.
 */
import * as simulador from './simulador.js'

export const URL_API_PADRAO = 'http://localhost:3001/api'

const API_URL = String(import.meta.env.VITE_API_URL ?? '')
  .trim()
  .replace(/\/+$/, '')

export const usandoSimulador = !API_URL

/** Evento disparado quando o backend recusa o token (HTTP 401). */
export const EVENTO_SESSAO_EXPIRADA = 'nassau:sessao-expirada'

const CHAVE_SESSAO = simulador.CHAVE_SESSAO

/** Erro de comunicacao com a API, com o status HTTP e o codigo do backend. */
export class ErroApi extends Error {
  constructor(mensagem, { status = 0, codigo = null, offline = false } = {}) {
    super(mensagem)
    this.name = 'ErroApi'
    this.status = status
    this.codigo = codigo
    this.offline = offline
  }
}

export function ehErroOffline(erro) {
  return Boolean(erro?.offline)
}

export function ehErroNaoAutorizado(erro) {
  return erro?.status === 401
}

function mensagemPadrao(status) {
  if (status === 400) return 'Dados invalidos enviados ao servidor.'
  if (status === 401) return 'Sessao expirada. Entre novamente.'
  if (status === 403) return 'Seu perfil nao tem permissao para esta acao.'
  if (status === 404) return 'Recurso nao encontrado.'
  if (status === 409) return 'A acao nao pode ser concluida no estado atual.'
  if (status >= 500) return 'Erro interno do servidor.'
  return `Erro ${status} ao comunicar com o servidor.`
}

function dadosDe(resposta) {
  return resposta?.dados ?? resposta ?? null
}

function extrairSenha(resposta) {
  return dadosDe(resposta)?.senha ?? resposta?.senha ?? null
}

function extrairLista(resposta, chave) {
  const dados = dadosDe(resposta)
  if (Array.isArray(dados)) return dados
  return dados?.[chave] ?? resposta?.[chave] ?? []
}

function queryString(parametros) {
  const partes = Object.entries(parametros)
    .filter(([, valor]) => valor !== null && valor !== undefined && valor !== '')
    .map(([chave, valor]) => `${encodeURIComponent(chave)}=${encodeURIComponent(valor)}`)
  return partes.length ? `?${partes.join('&')}` : ''
}

/*
 * Normalizadores.
 *
 * O contrato documentado (docs/api-contract.md, secao 4) define os modelos em
 * camelCase, mas nao todas as rotas do backend aplicam os mappers de
 * `backend/src/utils/mappers.js`: guiches, usuarios e auditoria saem com as
 * colunas do banco (snake_case). Estas funcoes aceitam os dois formatos para
 * que as telas nao dependam do nome do campo. A divergencia esta registrada
 * no contrato da API.
 */
function normalizarGuiche(bruto) {
  if (!bruto) return null
  return {
    id: bruto.id ?? null,
    numero: bruto.numero ?? null,
    descricao: bruto.descricao ?? null,
    ativo: Boolean(bruto.ativo),
    atendenteAtualId: bruto.atendenteAtualId ?? bruto.atendente_atual_id ?? null,
    atendenteNome: bruto.atendenteNome ?? bruto.atendente_nome ?? null,
    atendenteLogin: bruto.atendenteLogin ?? bruto.atendente_login ?? null,
    criadoEm: bruto.criadoEm ?? bruto.criado_em ?? null,
    atualizadoEm: bruto.atualizadoEm ?? bruto.atualizado_em ?? null,
  }
}

function normalizarUsuario(bruto) {
  if (!bruto) return null
  return {
    id: bruto.id ?? null,
    nome: bruto.nome ?? '',
    login: bruto.login ?? bruto.usuario ?? '',
    email: bruto.email ?? null,
    perfil: String(bruto.perfil ?? '').toLowerCase(),
    ativo: Boolean(bruto.ativo),
    criadoEm: bruto.criadoEm ?? bruto.criado_em ?? null,
    atualizadoEm: bruto.atualizadoEm ?? bruto.atualizado_em ?? null,
  }
}

function normalizarEventoAuditoria(bruto) {
  if (!bruto) return null
  return {
    id: bruto.id ?? null,
    usuarioId: bruto.usuarioId ?? bruto.usuario_id ?? null,
    usuarioLogin: bruto.usuarioLogin ?? bruto.usuario_login ?? null,
    usuarioNome: bruto.usuarioNome ?? bruto.usuario_nome ?? null,
    senhaId: bruto.senhaId ?? bruto.senha_id ?? null,
    senhaCodigo: bruto.senhaCodigo ?? bruto.senha_codigo ?? null,
    guicheId: bruto.guicheId ?? bruto.guiche_id ?? null,
    guicheNumero: bruto.guicheNumero ?? bruto.guiche_numero ?? null,
    acao: bruto.acao ?? null,
    detalhes: bruto.detalhes ?? null,
    ipOrigem: bruto.ipOrigem ?? bruto.ip_origem ?? null,
    criadoEm: bruto.criadoEm ?? bruto.criado_em ?? null,
  }
}

/* ---------------- Sessao ---------------- */

export function sessaoAtual() {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE_SESSAO))
  } catch {
    return null
  }
}

export function definirSessao(sessao) {
  sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao))
}

export function logout() {
  sessionStorage.removeItem(CHAVE_SESSAO)
}

function tokenAtual() {
  return sessaoAtual()?.token ?? null
}

/* ---------------- Requisicao ---------------- */

async function requisicao(caminho, { method = 'GET', body, headers } = {}) {
  const token = tokenAtual()
  let resposta
  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ErroApi('Nao foi possivel conectar ao servidor.', { offline: true })
  }

  const texto = await resposta.text().catch(() => '')
  let corpo = null
  if (texto) {
    try {
      corpo = JSON.parse(texto)
    } catch {
      corpo = null
    }
  }

  if (!resposta.ok) {
    const erro = new ErroApi(corpo?.mensagem ?? corpo?.erro ?? mensagemPadrao(resposta.status), {
      status: resposta.status,
      codigo: corpo?.codigo ?? null,
    })
    if (resposta.status === 401) {
      logout()
      window.dispatchEvent(new CustomEvent(EVENTO_SESSAO_EXPIRADA))
    }
    throw erro
  }

  return corpo
}

/* ---------------- Autenticacao ---------------- */

export async function login(loginInformado, senha) {
  const bruto = usandoSimulador
    ? await simulador.login(loginInformado, senha)
    : await requisicao('/auth/login', { method: 'POST', body: { login: loginInformado, senha } })

  const dados = dadosDe(bruto) ?? {}
  const usuario = dados.usuario ?? {}
  const token = dados.token ?? bruto?.token ?? null

  if (!token) {
    throw new ErroApi('Resposta de login invalida: token ausente.')
  }

  const sessao = {
    id: usuario.id ?? bruto?.id ?? null,
    token,
    usuario: usuario.login ?? usuario.usuario ?? loginInformado,
    nome: dados.nome ?? usuario.nome ?? loginInformado,
    perfil: String(dados.perfil ?? usuario.perfil ?? '').toUpperCase(),
  }
  definirSessao(sessao)
  return sessao
}

/** Confere o token atual no backend e devolve o perfil atualizado (GET /auth/me). */
export async function perfilAtual() {
  if (usandoSimulador) return simulador.perfilAtual()
  const res = await requisicao('/auth/me')
  const usuario = dadosDe(res)?.usuario ?? {}
  const sessao = sessaoAtual()
  if (!sessao) return null
  const atualizada = {
    ...sessao,
    id: usuario.id ?? sessao.id,
    usuario: usuario.login ?? sessao.usuario,
    nome: usuario.nome ?? sessao.nome,
    perfil: String(usuario.perfil ?? sessao.perfil ?? '').toUpperCase(),
  }
  definirSessao(atualizada)
  return atualizada
}

/* ---------------- Totem ---------------- */

export async function emitirSenha(tipo) {
  if (usandoSimulador) return simulador.emitirSenha(tipo)
  const res = await requisicao('/senhas', { method: 'POST', body: { tipo } })
  return extrairSenha(res)
}

/* ---------------- Painel ---------------- */

export async function listarUltimasChamadas(limite = 5) {
  if (usandoSimulador) return simulador.listarUltimasChamadas(limite)
  const res = await requisicao(`/senhas/painel${queryString({ limit: limite })}`)
  return extrairLista(res, 'chamadas')
}

/* ---------------- Expediente ---------------- */

function normalizarExpediente(bruto) {
  const dados = dadosDe(bruto) ?? {}
  return {
    dataReferencia: dados.dataReferencia ?? null,
    encerradoManualmente: Boolean(dados.encerradoManualmente),
    expedienteEncerrado: Boolean(dados.expedienteEncerrado),
    expedienteAberto: Boolean(dados.expedienteAberto),
    motivoExpediente: dados.motivoExpediente ?? null,
    encerradoEm: dados.encerradoEm ?? null,
    reabertoEm: dados.reabertoEm ?? null,
    ultimoTipoChamado: dados.ultimoTipoChamado ?? null,
    descartadas: dados.descartadas ?? null,
  }
}

export async function consultarExpediente() {
  if (usandoSimulador) return simulador.consultarExpediente()
  return normalizarExpediente(await requisicao('/expediente'))
}

export async function encerrarExpediente() {
  if (usandoSimulador) return simulador.encerrarExpediente()
  return normalizarExpediente(await requisicao('/expediente/encerrar', { method: 'POST', body: {} }))
}

export async function reabrirExpediente() {
  if (usandoSimulador) return simulador.reabrirExpediente()
  return normalizarExpediente(await requisicao('/expediente/reabrir', { method: 'POST', body: {} }))
}

/* ---------------- Fila ---------------- */

export async function resumoFila() {
  if (usandoSimulador) return simulador.resumoFila()
  const dados = dadosDe(await requisicao('/senhas/fila')) ?? {}
  const contagem = dados.contagem ?? {}
  return {
    total: Number(dados.total ?? contagem.total ?? 0),
    SP: Number(dados.SP ?? contagem.SP ?? 0),
    SG: Number(dados.SG ?? contagem.SG ?? 0),
    SE: Number(dados.SE ?? contagem.SE ?? 0),
    ultimaChamada: dados.ultimaChamada ?? null,
    expedienteAberto: Boolean(dados.expedienteAberto),
    expedienteEncerrado: Boolean(dados.expedienteEncerrado),
    motivoExpediente: dados.motivoExpediente ?? null,
  }
}

/* ---------------- Guiches ---------------- */

export async function listarGuiches({ ativos = false } = {}) {
  if (usandoSimulador) return simulador.listarGuiches({ ativos })
  const res = await requisicao(`/guiches${ativos ? '?ativos=true' : ''}`)
  return extrairLista(res, 'guiches').map(normalizarGuiche)
}

export async function criarGuiche({ numero, descricao, ativo = true }) {
  if (usandoSimulador) return simulador.criarGuiche({ numero, descricao, ativo })
  const res = await requisicao('/guiches', { method: 'POST', body: { numero, descricao, ativo } })
  return normalizarGuiche(dadosDe(res)?.guiche)
}

export async function atualizarGuiche(id, dados) {
  if (usandoSimulador) return simulador.atualizarGuiche(id, dados)
  const res = await requisicao(`/guiches/${id}`, { method: 'PUT', body: dados })
  return normalizarGuiche(dadosDe(res)?.guiche)
}

export async function ocuparGuiche(id) {
  if (usandoSimulador) return simulador.ocuparGuiche(id)
  const res = await requisicao(`/guiches/${id}/ocupar`, { method: 'POST' })
  return normalizarGuiche(dadosDe(res)?.guiche)
}

export async function liberarGuiche(id) {
  if (usandoSimulador) return simulador.liberarGuiche(id)
  const res = await requisicao(`/guiches/${id}/liberar`, { method: 'POST' })
  return normalizarGuiche(dadosDe(res)?.guiche)
}

export async function atendimentoAtual(guicheId) {
  if (usandoSimulador) return simulador.atendimentoAtual(guicheId)
  const res = await requisicao(`/guiches/${guicheId}/atendimento-atual`)
  return extrairSenha(res)
}

/* ---------------- Atendimento ---------------- */

export async function chamarProxima(guicheId) {
  if (usandoSimulador) return simulador.chamarProxima({ guicheId })
  const res = await requisicao('/senhas/reservar-proxima', {
    method: 'POST',
    body: { guicheId },
  })
  return extrairSenha(res)
}

export async function chamarNovamente(id) {
  if (usandoSimulador) return simulador.chamarNovamente(id)
  const res = await requisicao(`/senhas/${id}/chamar-novamente`, { method: 'POST' })
  return extrairSenha(res)
}

export async function iniciarAtendimento(id) {
  if (usandoSimulador) return simulador.iniciarAtendimento(id)
  const res = await requisicao(`/senhas/${id}/iniciar`, { method: 'POST' })
  return extrairSenha(res)
}

export async function finalizarAtendimento(id) {
  if (usandoSimulador) return simulador.finalizarAtendimento(id)
  const res = await requisicao(`/senhas/${id}/finalizar`, { method: 'POST' })
  return extrairSenha(res)
}

export async function registrarNaoComparecimento(id) {
  if (usandoSimulador) return simulador.registrarNaoComparecimento(id)
  const res = await requisicao(`/senhas/${id}/nao-compareceu`, { method: 'POST' })
  return extrairSenha(res)
}

/* ---------------- Relatorios ---------------- */

export async function listarSenhasDoPeriodo(periodo, referencia) {
  if (usandoSimulador) return simulador.listarSenhasDoPeriodo(periodo, referencia)
  const res = await requisicao(`/relatorios/senhas${queryString({ periodo, referencia })}`)
  return extrairLista(res, 'senhas')
}

/* ---------------- Auditoria ---------------- */

export async function listarEventosAuditoria({
  limite = 20,
  offset = 0,
  acao = null,
  usuarioId = null,
} = {}) {
  if (usandoSimulador) return simulador.listarEventosAuditoria({ limite, offset, acao, usuarioId })
  const res = await requisicao(`/auditoria${queryString({ limite, offset, acao, usuarioId })}`)
  return extrairLista(res, 'eventos').map(normalizarEventoAuditoria)
}

/* ---------------- Usuarios (gestor) ---------------- */

export async function listarUsuarios({ perfil = null, ativo = null } = {}) {
  if (usandoSimulador) return simulador.listarUsuarios({ perfil, ativo })
  const res = await requisicao(
    `/usuarios${queryString({
      perfil,
      ativo: ativo === null || ativo === undefined ? null : String(ativo),
    })}`,
  )
  return extrairLista(res, 'usuarios').map(normalizarUsuario)
}

export async function criarUsuario({ nome, login: loginUsuario, email, senha, perfil }) {
  if (usandoSimulador) {
    return simulador.criarUsuario({ nome, login: loginUsuario, email, senha, perfil })
  }
  const res = await requisicao('/usuarios', {
    method: 'POST',
    body: { nome, login: loginUsuario, email, senha, perfil },
  })
  return normalizarUsuario(dadosDe(res)?.usuario)
}

export async function atualizarUsuario(id, dados) {
  if (usandoSimulador) return simulador.atualizarUsuario(id, dados)
  const res = await requisicao(`/usuarios/${id}`, { method: 'PUT', body: dados })
  return normalizarUsuario(dadosDe(res)?.usuario)
}

export async function definirStatusUsuario(id, ativo) {
  if (usandoSimulador) return simulador.definirStatusUsuario(id, ativo)
  const res = await requisicao(`/usuarios/${id}/status`, { method: 'PATCH', body: { ativo } })
  return normalizarUsuario(dadosDe(res)?.usuario)
}
