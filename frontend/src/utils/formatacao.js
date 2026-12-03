export const TIPOS_SENHA = {
  SP: { codigo: 'SP', nome: 'Prioritária', classe: 'sp' },
  SE: { codigo: 'SE', nome: 'Retirada de Exames', classe: 'se' },
  SG: { codigo: 'SG', nome: 'Geral', classe: 'sg' },
}

export const STATUS_SENHA = {
  EMITIDA: 'Emitida',
  AGUARDANDO: 'Aguardando',
  CHAMADA: 'Chamada',
  CHAMADA_NOVAMENTE: 'Chamada novamente',
  EM_ATENDIMENTO: 'Em atendimento',
  ATENDIDA: 'Atendida',
  NAO_COMPARECEU: 'Não compareceu',
  DESCARTADA: 'Descartada',
}

export function formatarDataHora(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatarHora(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('pt-BR')
}

export function formatarDuracao(ms) {
  if (ms == null || Number.isNaN(ms)) return '—'
  const totalSeg = Math.round(ms / 1000)
  const min = Math.floor(totalSeg / 60)
  const seg = totalSeg % 60
  return `${min} min ${String(seg).padStart(2, '0')} s`
}

export function hojeISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Ações registradas pelo backend em auditoria_eventos (docs/api-contract.md).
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

const ROTULOS_ACAO = {
  LOGIN: 'Login',
  LOGIN_FALHA: 'Falha de login',
  SENHA_EMITIDA: 'Senha emitida',
  SENHA_RESERVADA: 'Senha chamada',
  SENHA_CHAMADA_NOVAMENTE: 'Segunda chamada',
  SENHA_ATENDIMENTO_INICIADO: 'Atendimento iniciado',
  SENHA_ATENDIMENTO_FINALIZADO: 'Atendimento finalizado',
  SENHA_NAO_COMPARECEU: 'Não compareceu',
  SENHA_STATUS_ATUALIZADO: 'Status atualizado',
  SENHAS_DESCARTADAS: 'Senhas descartadas',
  EXPEDIENTE_ENCERRADO: 'Expediente encerrado',
  EXPEDIENTE_REABERTO: 'Expediente reaberto',
  GUICHE_CRIADO: 'Guichê criado',
  GUICHE_ATUALIZADO: 'Guichê atualizado',
  GUICHE_OCUPADO: 'Guichê ocupado',
  GUICHE_LIBERADO: 'Guichê liberado',
  USUARIO_CRIADO: 'Usuário criado',
  USUARIO_ATUALIZADO: 'Usuário atualizado',
  USUARIO_ATIVADO: 'Usuário ativado',
  USUARIO_DESATIVADO: 'Usuário desativado',
}

export function rotuloAcaoAuditoria(acao) {
  return ROTULOS_ACAO[acao] ?? acao ?? '—'
}

export function formatarPerfil(perfil) {
  const normalizado = String(perfil ?? '').toLowerCase()
  if (normalizado === 'gestor') return 'Gestor'
  if (normalizado === 'atendente') return 'Atendente'
  return perfil || '—'
}
