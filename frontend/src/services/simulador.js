/*
 * Simulador local do backend (Agente Sistema - AS).
 *
 * Usado SOMENTE enquanto a API REST do backend nao estiver disponivel
 * (variavel VITE_API_URL nao configurada). Os dados ficam no localStorage
 * do navegador, o que permite abrir o Totem, o Painel e o Terminal em abas
 * diferentes e ver a sincronizacao entre elas.
 *
 * Quando o backend estiver em execucao, basta definir VITE_API_URL no
 * arquivo frontend/.env e o frontend passara a consumir a API real.
 *
 * O simulador reproduz o CONTRATO do backend (incluindo os envelopes de
 * resposta, que a camada api.js normaliza), mas nao substitui as regras
 * oficiais: prioridade, maquina de estados e expediente sao sempre
 * decididos no servidor quando a API esta conectada.
 *
 * Observacao de seguranca: como o simulador roda no navegador, as senhas
 * dos usuarios de teste ficam em texto puro no localStorage. Isso e
 * aceitavel apenas para demonstracao local, nunca para producao.
 */

const CHAVE = 'nassauTickets:dados'
export const CHAVE_SESSAO = 'nassauTickets:sessao'

export const HORA_INICIO = 7
export const HORA_FIM = 17

const ignorarExpediente = import.meta.env.VITE_IGNORAR_EXPEDIENTE === 'true'

const USUARIOS_INICIAIS = [
  { id: 1, usuario: 'atendente1', login: 'atendente1', senha: '1234', nome: 'Atendente 1', perfil: 'atendente', email: null, ativo: true },
  { id: 2, usuario: 'atendente2', login: 'atendente2', senha: '1234', nome: 'Atendente 2', perfil: 'atendente', email: null, ativo: true },
  { id: 3, usuario: 'gestor', login: 'gestor', senha: 'admin123', nome: 'Gestor', perfil: 'gestor', email: null, ativo: true },
]

const GUICHES_INICIAIS = [1, 2, 3, 4, 5].map((numero) => ({
  id: numero,
  numero,
  descricao: `Guichê ${String(numero).padStart(2, '0')}`,
  ativo: true,
  atendenteAtualId: null,
}))

export const ACOES_AUDITORIA = [
  'LOGIN',
  'LOGIN_FALHA',
  'SENHA_EMITIDA',
  'SENHA_RESERVADA',
  'SENHA_CHAMADA_NOVAMENTE',
  'SENHA_ATENDIMENTO_INICIADO',
  'SENHA_ATENDIMENTO_FINALIZADO',
  'SENHA_NAO_COMPARECEU',
  'SENHA_STATUS_ATUALIZADO',
  'SENHAS_DESCARTADAS',
  'EXPEDIENTE_ENCERRADO',
  'EXPEDIENTE_REABERTO',
  'GUICHE_CRIADO',
  'GUICHE_ATUALIZADO',
  'GUICHE_OCUPADO',
  'GUICHE_LIBERADO',
  'USUARIO_CRIADO',
  'USUARIO_ATUALIZADO',
  'USUARIO_ATIVADO',
  'USUARIO_DESATIVADO',
]

function estadoInicial() {
  return {
    senhas: [],
    sequencias: {},
    proximoId: 1,
    dia: prefixoData(), // dia (YYMMDD) a que se referem a prioridade e o expediente
    ultimoTipoChamado: null, // ultimo tipo chamado NO DIA - reinicia diariamente
    expedienteEncerrado: false, // true apos o encerramento manual do expediente NO DIA
    guiches: GUICHES_INICIAIS.map((g) => ({ ...g })),
    proximoIdGuiche: 6,
    usuarios: USUARIOS_INICIAIS.map((u) => ({ ...u })),
    proximoIdUsuario: 4,
    auditoria: [],
    proximoIdEvento: 1,
  }
}

/*
 * Garante que dados salvos por versoes anteriores do simulador (sem
 * guiches, usuarios e auditoria) continuem funcionando.
 */
function garantirEstrutura(dados) {
  const base = estadoInicial()
  dados.guiches ??= base.guiches
  dados.proximoIdGuiche ??= Math.max(0, ...dados.guiches.map((g) => g.id)) + 1
  dados.usuarios ??= base.usuarios
  dados.proximoIdUsuario ??= Math.max(0, ...dados.usuarios.map((u) => u.id)) + 1
  dados.usuarios.forEach((u) => {
    u.login ??= u.usuario
    u.usuario ??= u.login
    u.perfil = String(u.perfil || 'atendente').toLowerCase()
    u.ativo ??= true
    u.email ??= null
  })
  dados.auditoria ??= []
  dados.proximoIdEvento ??= Math.max(0, ...dados.auditoria.map((e) => e.id)) + 1
  dados.guiches.forEach((g) => {
    g.ativo ??= true
    g.atendenteAtualId ??= null
    g.descricao ??= `Guichê ${String(g.numero).padStart(2, '0')}`
  })
}

/*
 * Virada de dia: ao detectar uma nova data,
 *  - reinicia a alternancia de prioridade (o dia sempre comeca por SP);
 *  - reabre o expediente que foi encerrado manualmente no dia anterior;
 *  - descarta as senhas de dias anteriores que ficaram na fila.
 * Retorna true quando houve alteracao.
 */
function aplicarViradaDeDia(dados) {
  const hoje = prefixoData()
  if (dados.dia === hoje) return false
  dados.dia = hoje
  dados.ultimoTipoChamado = null
  dados.expedienteEncerrado = false
  dados.senhas.forEach((s) => {
    if (s.status === 'AGUARDANDO' && !String(s.numero).startsWith(hoje)) s.status = 'DESCARTADA'
  })
  return true
}

function ler() {
  let dados
  try {
    const bruto = localStorage.getItem(CHAVE)
    dados = bruto ? JSON.parse(bruto) : estadoInicial()
  } catch {
    dados = estadoInicial()
  }
  garantirEstrutura(dados)
  if (aplicarViradaDeDia(dados)) salvar(dados)
  return dados
}

function salvar(dados) {
  localStorage.setItem(CHAVE, JSON.stringify(dados))
}

function prefixoData(data = new Date()) {
  const ano = String(data.getFullYear()).slice(-2)
  const mes = String(data.getMonth() + 1).padStart(2, '0')
  const dia = String(data.getDate()).padStart(2, '0')
  return `${ano}${mes}${dia}`
}

export function dentroDoExpediente(data = new Date()) {
  if (ignorarExpediente) return true
  const hora = data.getHours()
  return hora >= HORA_INICIO && hora < HORA_FIM
}

// Situacao do expediente considerando o horario E o encerramento manual
function situacaoExpediente(dados) {
  if (dados.expedienteEncerrado) {
    return { aberto: false, motivo: 'Expediente encerrado pelo gestor. Novas chamadas e emissões estão bloqueadas até o próximo dia.' }
  }
  if (!dentroDoExpediente()) {
    return { aberto: false, motivo: `Fora do horário de expediente (${HORA_INICIO}h às ${HORA_FIM}h).` }
  }
  return { aberto: true, motivo: null }
}

function erro(mensagem, codigo = 'VALIDATION_ERROR') {
  const falha = new Error(mensagem)
  falha.codigo = codigo
  return falha
}

// Simula a latencia de rede para que os estados de "carregando" aparecam
function responder(valor) {
  return new Promise((resolve) => setTimeout(() => resolve(valor), 120))
}

function responderErro(mensagem, codigo) {
  return new Promise((_, reject) => setTimeout(() => reject(erro(mensagem, codigo)), 80))
}

/* ---------------- Sessao e auditoria ---------------- */

export function sessaoAtual() {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE_SESSAO))
  } catch {
    return null
  }
}

function usuarioDaSessao() {
  const sessao = sessaoAtual()
  if (!sessao) return null
  return { id: sessao.id ?? null, login: sessao.usuario ?? null, nome: sessao.nome ?? null, perfil: String(sessao.perfil || '').toLowerCase() }
}

function registrarAuditoria(dados, acao, { senhaId = null, guicheId = null, detalhes = null } = {}) {
  const usuario = usuarioDaSessao()
  const senha = senhaId ? dados.senhas.find((s) => s.id === senhaId) : null
  const guiche = guicheId ? dados.guiches.find((g) => g.id === guicheId) : null
  const evento = {
    id: dados.proximoIdEvento++,
    usuarioId: usuario?.id ?? null,
    usuarioLogin: usuario?.login ?? null,
    usuarioNome: usuario?.nome ?? null,
    senhaId: senha?.id ?? null,
    senhaCodigo: senha?.numero ?? null,
    guicheId: guiche?.id ?? null,
    guicheNumero: guiche?.numero ?? null,
    acao,
    detalhes,
    ipOrigem: '127.0.0.1',
    criadoEm: new Date().toISOString(),
  }
  dados.auditoria.unshift(evento)
  return evento
}

function guicheComAtendente(dados, guiche) {
  const atendente = guiche.atendenteAtualId
    ? dados.usuarios.find((u) => u.id === guiche.atendenteAtualId)
    : null
  return {
    ...guiche,
    atendenteNome: atendente?.nome ?? null,
    atendenteLogin: atendente?.login ?? null,
  }
}

/* ---------------- Totem (AC) ---------------- */

export function emitirSenha(tipo) {
  if (!['SP', 'SG', 'SE'].includes(tipo)) return responderErro('Tipo de senha inválido.')
  const dados = ler()
  const expediente = situacaoExpediente(dados)
  if (!expediente.aberto) return responderErro(`${expediente.motivo} Não é possível emitir senhas.`, 'EXPEDIENTE_ENCERRADO')
  const dia = prefixoData()
  const chaveSeq = `${dia}-${tipo}`
  const seq = (dados.sequencias[chaveSeq] ?? 0) + 1
  if (seq > 999) return responderErro('Limite diário de senhas para este tipo atingido.')
  dados.sequencias[chaveSeq] = seq

  const senha = {
    id: dados.proximoId++,
    numero: `${dia}-${tipo}${String(seq).padStart(3, '0')}`,
    codigo: `${dia}-${tipo}${String(seq).padStart(3, '0')}`,
    tipo,
    sequencial: seq,
    status: 'AGUARDANDO', // EMITIDA -> AGUARDANDO ocorre imediatamente apos a emissao
    emitidaEm: new Date().toISOString(),
    chamadas: [],
    guicheId: null,
    guiche: null,
    guicheNumero: null,
    atendenteId: null,
    atendente: null,
    inicioEm: null,
    fimEm: null,
  }
  dados.senhas.push(senha)
  registrarAuditoria(dados, 'SENHA_EMITIDA', { senhaId: senha.id, detalhes: { codigo: senha.numero, tipo } })
  salvar(dados)
  return responder(senha)
}

/* ---------------- Painel ---------------- */

export function listarUltimasChamadas(limite = 5) {
  const { senhas } = ler()
  const chamadas = senhas
    .filter((s) => s.chamadas.length > 0)
    .sort((a, b) => ultimaChamada(b) - ultimaChamada(a))
    .slice(0, limite)
  return responder(chamadas)
}

function ultimaChamada(senha) {
  return new Date(senha.chamadas[senha.chamadas.length - 1]).getTime()
}

/* ---------------- Expediente ---------------- */

function statusDoExpediente(dados) {
  const { aberto, motivo } = situacaoExpediente(dados)
  const hoje = new Date()
  return {
    dataReferencia: `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`,
    encerradoManualmente: dados.expedienteEncerrado,
    expedienteAberto: aberto,
    expedienteEncerrado: dados.expedienteEncerrado,
    motivoExpediente: motivo,
    ultimoTipoChamado: dados.ultimoTipoChamado,
    descartadas: null,
  }
}

export function consultarExpediente() {
  return responder(statusDoExpediente(ler()))
}

export function resumoFila() {
  const dados = ler()
  const { senhas } = dados
  const aguardando = senhas.filter((s) => s.status === 'AGUARDANDO')
  return responder({
    total: aguardando.length,
    SP: aguardando.filter((s) => s.tipo === 'SP').length,
    SE: aguardando.filter((s) => s.tipo === 'SE').length,
    SG: aguardando.filter((s) => s.tipo === 'SG').length,
    ...statusDoExpediente(dados),
  })
}

export function encerrarExpediente() {
  const dados = ler()
  if (dados.expedienteEncerrado) return responderErro('O expediente de hoje já foi encerrado.', 'CONFLICT')
  let descartadas = 0
  dados.senhas.forEach((s) => {
    if (s.status === 'AGUARDANDO') {
      s.status = 'DESCARTADA'
      descartadas++
    }
  })
  // Marca o dia como encerrado: bloqueia novas chamadas e emissoes ate a virada do dia.
  // Atendimentos ja chamados/em andamento podem ser concluidos normalmente.
  dados.expedienteEncerrado = true
  registrarAuditoria(dados, 'EXPEDIENTE_ENCERRADO', { detalhes: { dataReferencia: statusDoExpediente(dados).dataReferencia, descartadas } })
  salvar(dados)
  return responder({ ...statusDoExpediente(dados), descartadas })
}

// Permite ao gestor desfazer um encerramento feito por engano (no mesmo dia)
export function reabrirExpediente() {
  const dados = ler()
  if (!dados.expedienteEncerrado) return responderErro('O expediente não está encerrado.', 'CONFLICT')
  dados.expedienteEncerrado = false
  registrarAuditoria(dados, 'EXPEDIENTE_REABERTO', { detalhes: { dataReferencia: statusDoExpediente(dados).dataReferencia } })
  salvar(dados)
  return responder(statusDoExpediente(dados))
}

/* ---------------- Guiches ---------------- */

export function listarGuiches({ ativos = false } = {}) {
  const dados = ler()
  const lista = dados.guiches
    .filter((g) => (ativos ? g.ativo : true))
    .sort((a, b) => a.numero - b.numero)
    .map((g) => guicheComAtendente(dados, g))
  return responder(lista)
}

export function ocuparGuiche(id) {
  const dados = ler()
  const guiche = dados.guiches.find((g) => g.id === Number(id))
  const usuario = usuarioDaSessao()
  if (!guiche) return responderErro('Guichê não encontrado.', 'NOT_FOUND')
  if (!usuario?.id) return responderErro('Sessão inválida.', 'UNAUTHORIZED')
  if (!guiche.ativo) return responderErro('Guichê inativo.')
  if (guiche.atendenteAtualId && guiche.atendenteAtualId !== usuario.id) {
    return responderErro('Guichê já está ocupado por outro atendente.', 'CONFLICT')
  }
  // Libera eventual guiche anterior ocupado pelo mesmo atendente
  dados.guiches.forEach((g) => {
    if (g.atendenteAtualId === usuario.id && g.id !== guiche.id) g.atendenteAtualId = null
  })
  guiche.atendenteAtualId = usuario.id
  registrarAuditoria(dados, 'GUICHE_OCUPADO', { guicheId: guiche.id })
  salvar(dados)
  return responder(guicheComAtendente(dados, guiche))
}

export function liberarGuiche(id) {
  const dados = ler()
  const guiche = dados.guiches.find((g) => g.id === Number(id))
  const usuario = usuarioDaSessao()
  if (!guiche) return responderErro('Guichê não encontrado.', 'NOT_FOUND')
  const gestor = usuario?.perfil === 'gestor'
  if (!gestor && guiche.atendenteAtualId !== null && guiche.atendenteAtualId !== usuario?.id) {
    return responderErro('Apenas o atendente alocado ou o gestor pode liberar este guichê.', 'FORBIDDEN')
  }
  guiche.atendenteAtualId = null
  registrarAuditoria(dados, 'GUICHE_LIBERADO', { guicheId: guiche.id })
  salvar(dados)
  return responder(guicheComAtendente(dados, guiche))
}

export function criarGuiche({ numero, descricao = null, ativo = true }) {
  const dados = ler()
  const num = Number(numero)
  if (!Number.isInteger(num) || num <= 0) return responderErro('Número do guichê deve ser um inteiro positivo.')
  if (dados.guiches.some((g) => g.numero === num)) return responderErro('Já existe um guichê com este número.', 'DUPLICATE_ENTRY')
  const guiche = {
    id: dados.proximoIdGuiche++,
    numero: num,
    descricao: descricao ? String(descricao).trim() : `Guichê ${String(num).padStart(2, '0')}`,
    ativo: Boolean(ativo),
    atendenteAtualId: null,
  }
  dados.guiches.push(guiche)
  registrarAuditoria(dados, 'GUICHE_CRIADO', { guicheId: guiche.id, detalhes: { numero: guiche.numero } })
  salvar(dados)
  return responder(guicheComAtendente(dados, guiche))
}

export function atualizarGuiche(id, { numero, descricao, ativo } = {}) {
  const dados = ler()
  const guiche = dados.guiches.find((g) => g.id === Number(id))
  if (!guiche) return responderErro('Guichê não encontrado.', 'NOT_FOUND')

  if (numero !== undefined) {
    const num = Number(numero)
    if (!Number.isInteger(num) || num <= 0) return responderErro('Número do guichê deve ser um inteiro positivo.')
    if (dados.guiches.some((g) => g.numero === num && g.id !== guiche.id)) {
      return responderErro('Já existe outro guichê com este número.', 'DUPLICATE_ENTRY')
    }
    guiche.numero = num
  }
  if (descricao !== undefined) guiche.descricao = descricao ? String(descricao).trim() : null
  if (ativo !== undefined) guiche.ativo = Boolean(ativo)

  registrarAuditoria(dados, 'GUICHE_ATUALIZADO', { guicheId: guiche.id, detalhes: { numero, descricao, ativo } })
  salvar(dados)
  return responder(guicheComAtendente(dados, guiche))
}

/* ---------------- Terminal do atendente (AA) ---------------- */

export function atendimentoAtual(guicheId) {
  const { senhas } = ler()
  const alvo = Number(guicheId)
  const atual = senhas.find(
    (s) =>
      (s.guicheId === alvo || s.guiche === alvo) &&
      ['CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO'].includes(s.status),
  )
  return responder(atual ?? null)
}

// Ordem de preferencia: [SP] -> [SE|SG] -> [SP] -> [SE|SG]
function ordemDePrioridade(ultimoTipo) {
  if (ultimoTipo === 'SP') return ['SE', 'SG', 'SP']
  return ['SP', 'SE', 'SG']
}

export function chamarProxima({ guicheId }) {
  const dados = ler()
  const usuario = usuarioDaSessao()
  const guiche = dados.guiches.find((g) => g.id === Number(guicheId))
  if (!guiche) return responderErro('Guichê não encontrado.', 'NOT_FOUND')
  if (!guiche.ativo) return responderErro('Guichê inativo.')
  if (guiche.atendenteAtualId && guiche.atendenteAtualId !== usuario?.id) {
    return responderErro('Guichê ocupado por outro atendente.', 'CONFLICT')
  }

  // Verificado a cada chamada: bloqueia tanto fora do horario quanto apos o encerramento manual
  const expediente = situacaoExpediente(dados)
  if (!expediente.aberto) return responderErro(`${expediente.motivo} Não é possível chamar senhas.`, 'EXPEDIENTE_ENCERRADO')

  const ocupado = dados.senhas.find(
    (s) => s.guicheId === guiche.id && ['CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO'].includes(s.status),
  )
  if (ocupado) return responderErro(`O guichê já possui a senha ${ocupado.numero} em andamento.`, 'CONFLICT')

  let escolhida = null
  // ultimoTipoChamado e reiniciado na virada do dia (aplicarViradaDeDia)
  for (const tipo of ordemDePrioridade(dados.ultimoTipoChamado)) {
    escolhida = dados.senhas.find(
      (s) => s.status === 'AGUARDANDO' && s.tipo === tipo && s.numero.startsWith(dados.dia),
    )
    if (escolhida) break
  }
  if (!escolhida) return responderErro('Não há senhas aguardando na fila.', 'EMPTY_QUEUE')

  escolhida.status = 'CHAMADA'
  escolhida.guicheId = guiche.id
  escolhida.guiche = guiche.numero
  escolhida.guicheNumero = guiche.numero
  escolhida.atendenteId = usuario?.id ?? null
  escolhida.atendente = usuario?.nome ?? null
  escolhida.chamadas.push(new Date().toISOString())
  dados.ultimoTipoChamado = escolhida.tipo
  registrarAuditoria(dados, 'SENHA_RESERVADA', {
    senhaId: escolhida.id,
    guicheId: guiche.id,
    detalhes: { codigo: escolhida.numero, tipo: escolhida.tipo },
  })
  salvar(dados)
  return responder(escolhida)
}

function alterarSenha(id, acao, alteracao) {
  const dados = ler()
  const senha = dados.senhas.find((s) => s.id === Number(id))
  if (!senha) return responderErro('Senha não encontrada.', 'NOT_FOUND')
  try {
    alteracao(senha)
  } catch (e) {
    return Promise.reject(e)
  }
  registrarAuditoria(dados, acao, {
    senhaId: senha.id,
    guicheId: senha.guicheId,
    detalhes: { codigo: senha.numero },
  })
  salvar(dados)
  return responder(senha)
}

export function chamarNovamente(id) {
  return alterarSenha(id, 'SENHA_CHAMADA_NOVAMENTE', (s) => {
    if (s.status !== 'CHAMADA') throw erro('Somente uma senha chamada uma vez pode ser chamada novamente.', 'INVALID_TRANSITION')
    s.status = 'CHAMADA_NOVAMENTE'
    s.chamadas.push(new Date().toISOString())
  })
}

export function iniciarAtendimento(id) {
  return alterarSenha(id, 'SENHA_ATENDIMENTO_INICIADO', (s) => {
    if (!['CHAMADA', 'CHAMADA_NOVAMENTE'].includes(s.status)) throw erro('A senha não está em chamada.', 'INVALID_TRANSITION')
    s.status = 'EM_ATENDIMENTO'
    s.inicioEm = new Date().toISOString()
  })
}

export function finalizarAtendimento(id) {
  return alterarSenha(id, 'SENHA_ATENDIMENTO_FINALIZADO', (s) => {
    if (s.status !== 'EM_ATENDIMENTO') throw erro('O atendimento ainda não foi iniciado.', 'INVALID_TRANSITION')
    s.status = 'ATENDIDA'
    s.fimEm = new Date().toISOString()
  })
}

export function registrarNaoComparecimento(id) {
  return alterarSenha(id, 'SENHA_NAO_COMPARECEU', (s) => {
    if (s.status !== 'CHAMADA_NOVAMENTE') {
      throw erro('O não comparecimento só pode ser registrado após a segunda chamada.', 'INVALID_TRANSITION')
    }
    s.status = 'NAO_COMPARECEU'
  })
}

/* ---------------- Login ---------------- */

export function login(usuario, senha) {
  const dados = ler()
  const loginInformado = String(usuario || '').trim()
  const encontrado = dados.usuarios.find((u) => u.login === loginInformado && u.ativo && u.senha === senha)
  if (!encontrado) return responderErro('Credenciais inválidas.', 'UNAUTHORIZED')
  const sessao = {
    id: encontrado.id,
    token: `simulado-${encontrado.login}`,
    usuario: encontrado.login,
    nome: encontrado.nome,
    perfil: encontrado.perfil.toUpperCase(),
  }
  sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao))
  registrarAuditoria(dados, 'LOGIN', { detalhes: { login: encontrado.login, perfil: encontrado.perfil } })
  salvar(dados)
  return responder(sessao)
}

export function perfilAtual() {
  const sessao = sessaoAtual()
  if (!sessao) return responder(null)
  const dados = ler()
  const encontrado = dados.usuarios.find((u) => u.id === sessao.id && u.ativo)
  if (!encontrado) {
    sessionStorage.removeItem(CHAVE_SESSAO)
    return responder(null)
  }
  return responder({
    ...sessao,
    usuario: encontrado.login,
    nome: encontrado.nome,
    perfil: encontrado.perfil.toUpperCase(),
  })
}

/* ---------------- Usuarios (gestor) ---------------- */

function usuarioPublico(u) {
  return {
    id: u.id,
    nome: u.nome,
    login: u.login,
    email: u.email ?? null,
    perfil: u.perfil,
    ativo: Boolean(u.ativo),
  }
}

function existeGestorAtivo(dados, excetoId = null) {
  return dados.usuarios.some(
    (u) => u.perfil === 'gestor' && u.ativo && u.id !== excetoId,
  )
}

export function listarUsuarios({ perfil = null, ativo = null } = {}) {
  const dados = ler()
  const lista = dados.usuarios
    .filter((u) => (perfil ? u.perfil === perfil : true))
    .filter((u) => (ativo === null || ativo === undefined ? true : Boolean(u.ativo) === Boolean(ativo)))
    .sort((a, b) => a.id - b.id)
    .map(usuarioPublico)
  return responder(lista)
}

export function criarUsuario({ nome, login: loginInformado, email = null, senha, perfil = 'atendente' }) {
  const dados = ler()
  const nomeLimpo = String(nome || '').trim()
  const loginLimpo = String(loginInformado || '').trim()
  const senhaTexto = String(senha || '')
  const perfilNormalizado = String(perfil || '').toLowerCase()

  if (!nomeLimpo || !loginLimpo || senhaTexto.length < 6) {
    return responderErro('Nome, login e senha (mínimo 6 caracteres) são obrigatórios.')
  }
  if (!['atendente', 'gestor'].includes(perfilNormalizado)) {
    return responderErro('Perfil inválido. Use "atendente" ou "gestor".')
  }
  if (dados.usuarios.some((u) => u.login === loginLimpo)) {
    return responderErro('Já existe um usuário com este login.', 'DUPLICATE_ENTRY')
  }
  if (perfilNormalizado === 'gestor' && existeGestorAtivo(dados)) {
    return responderErro('Já existe um usuário ativo com perfil de gestor no sistema.', 'SINGLE_GESTOR_LIMIT')
  }

  const usuario = {
    id: dados.proximoIdUsuario++,
    nome: nomeLimpo,
    login: loginLimpo,
    usuario: loginLimpo,
    email: email ? String(email).trim() : null,
    senha: senhaTexto,
    perfil: perfilNormalizado,
    ativo: true,
  }
  dados.usuarios.push(usuario)
  registrarAuditoria(dados, 'USUARIO_CRIADO', {
    detalhes: { alvoId: usuario.id, login: usuario.login, perfil: usuario.perfil },
  })
  salvar(dados)
  return responder(usuarioPublico(usuario))
}

export function atualizarUsuario(id, { nome, email, perfil, senha } = {}) {
  const dados = ler()
  const usuario = dados.usuarios.find((u) => u.id === Number(id))
  if (!usuario) return responderErro('Usuário não encontrado.', 'NOT_FOUND')

  const campos = []
  if (nome !== undefined) {
    const nomeLimpo = String(nome).trim()
    if (!nomeLimpo) return responderErro('Nome não pode ser vazio.')
    usuario.nome = nomeLimpo
    campos.push('nome')
  }
  if (email !== undefined) {
    usuario.email = email ? String(email).trim() : null
    campos.push('email')
  }
  if (perfil !== undefined) {
    const perfilNormalizado = String(perfil).toLowerCase()
    if (!['atendente', 'gestor'].includes(perfilNormalizado)) {
      return responderErro('Perfil inválido. Use "atendente" ou "gestor".')
    }
    if (usuario.ativo && perfilNormalizado === 'gestor' && existeGestorAtivo(dados, usuario.id)) {
      return responderErro('Já existe um usuário ativo com perfil de gestor no sistema.', 'SINGLE_GESTOR_LIMIT')
    }
    usuario.perfil = perfilNormalizado
    campos.push('perfil')
  }
  if (senha !== undefined) {
    const senhaTexto = String(senha)
    if (senhaTexto.length < 6) return responderErro('Senha deve ter no mínimo 6 caracteres.')
    usuario.senha = senhaTexto
    campos.push('senha')
  }

  registrarAuditoria(dados, 'USUARIO_ATUALIZADO', {
    detalhes: { alvoId: usuario.id, campos },
  })
  salvar(dados)
  return responder(usuarioPublico(usuario))
}

export function definirStatusUsuario(id, ativo) {
  const dados = ler()
  const usuario = dados.usuarios.find((u) => u.id === Number(id))
  const sessao = usuarioDaSessao()
  if (!usuario) return responderErro('Usuário não encontrado.', 'NOT_FOUND')
  if (sessao?.id === usuario.id && !ativo) {
    return responderErro('Não é permitido desativar o próprio usuário autenticado.')
  }
  if (ativo && usuario.perfil === 'gestor' && existeGestorAtivo(dados, usuario.id)) {
    return responderErro('Já existe um usuário ativo com perfil de gestor no sistema.', 'SINGLE_GESTOR_LIMIT')
  }
  usuario.ativo = Boolean(ativo)
  registrarAuditoria(dados, usuario.ativo ? 'USUARIO_ATIVADO' : 'USUARIO_DESATIVADO', {
    detalhes: { alvoId: usuario.id },
  })
  salvar(dados)
  return responder(usuarioPublico(usuario))
}

/* ---------------- Relatorios (Gestor) ---------------- */

export function listarSenhasDoPeriodo(periodo, referencia) {
  // periodo: 'diario' (referencia = 'AAAA-MM-DD') | 'mensal' (referencia = 'AAAA-MM')
  const { senhas } = ler()
  const filtradas = senhas.filter((s) => {
    const d = new Date(s.emitidaEm)
    const ano = d.getFullYear()
    const mes = String(d.getMonth() + 1).padStart(2, '0')
    const dia = String(d.getDate()).padStart(2, '0')
    return periodo === 'mensal' ? `${ano}-${mes}` === referencia : `${ano}-${mes}-${dia}` === referencia
  })
  return responder(filtradas)
}

/* ---------------- Auditoria (Gestor) ---------------- */

export function listarEventosAuditoria({ limite = 20, offset = 0, acao = null, usuarioId = null } = {}) {
  const { auditoria } = ler()
  const filtrados = auditoria
    .filter((e) => (acao ? e.acao === acao : true))
    .filter((e) => (usuarioId ? Number(e.usuarioId) === Number(usuarioId) : true))
    .sort((a, b) => (a.criadoEm === b.criadoEm ? b.id - a.id : (a.criadoEm < b.criadoEm ? 1 : -1)))
  const inicio = Math.max(Number(offset) || 0, 0)
  return responder(filtrados.slice(inicio, inicio + Math.min(Math.max(Number(limite) || 20, 1), 200)))
}

export function limparDados() {
  localStorage.removeItem(CHAVE)
  return responder(true)
}
