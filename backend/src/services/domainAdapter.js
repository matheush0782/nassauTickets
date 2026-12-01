import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const domainDir = path.resolve(__dirname, '../domain')

async function loadOptionalModule(filename) {
  const fullPath = path.join(domainDir, filename)
  if (!fs.existsSync(fullPath)) return null
  return import(pathToFileURL(fullPath).href)
}

const estadosMod = await loadOptionalModule('estados.mjs')
const prioridadeMod = await loadOptionalModule('prioridade.mjs')
const expedienteMod = await loadOptionalModule('expediente.mjs')

const missingModules = [
  !estadosMod?.podeTransitar && 'estados.mjs',
  !prioridadeMod?.ordemDeBusca && 'prioridade.mjs',
  !expedienteMod?.ControleExpediente && 'expediente.mjs',
].filter(Boolean)

if (missingModules.length > 0 && process.env.NODE_ENV !== 'test') {
  console.warn(
    `[domainAdapter] Modulos oficiais do Dev 2 nao encontrados em backend/src/domain/: ${missingModules.join(', ')}.`,
  )
}

/**
 * Cria as integrações de domínio com opções personalizadas.
 * Útil para testes que precisam injetar um horário controlado.
 *
 * @param {Object} [opcoes]
 * @param {() => Date} [opcoes.agora] - Função que retorna a data/hora atual.
 * @param {string} [opcoes.fusoHorario] - Fuso horário IANA (padrão: America/Recife).
 * @returns {Object} Integrações de domínio compatíveis com o padrão.
 */
export function createDomainIntegrations({ agora, fusoHorario } = {}) {
  const controleExpediente = expedienteMod?.ControleExpediente
    ? new expedienteMod.ControleExpediente({ agora, fusoHorario })
    : null

  return {
    hasEstados: Boolean(estadosMod?.podeTransitar),
    hasPrioridade: Boolean(prioridadeMod?.ordemDeBusca),
    hasExpediente: Boolean(controleExpediente),
    missingModules,

    podeTransitar: estadosMod?.podeTransitar || null,
    ordemDeBusca: prioridadeMod?.ordemDeBusca || null,
    controleExpediente,
    verificarExpedienteAberto: controleExpediente
      ? () => controleExpediente.estaAberto()
      : null,
  }
}

/**
 * Carrega os modulos de dominio do Desenvolvedor 2 (`estados.mjs`,
 * `prioridade.mjs`, `expediente.mjs`) quando presentes em `backend/src/domain/`.
 * Usa horário real (new Date()) para produção.
 */
export const domainIntegrations = createDomainIntegrations()