/**
 * Adaptador de integracao entre os modulos oficiais de dominio do Dev 2
 * (`src/domain/*.mjs`) e os servicos/repositorios do backend.
 *
 * Decisao de projeto (validacao Dev 2):
 * Os modulos oficiais sao importados **estaticamente**, de proposito. A versao
 * anterior carregava os arquivos de forma dinamica e *opcional* e, quando
 * algum deles nao era encontrado, o backend caia silenciosamente em regras
 * duplicadas — o que permitia contornar a maquina de estados oficial.
 * Com importacao estatica:
 *   - se `estados.mjs`, `prioridade.mjs` ou `expediente.mjs` faltar ou estiver
 *     com erro de sintaxe, o processo falha imediatamente (fail-fast);
 *   - existe uma unica fonte de verdade para as regras de negocio;
 *   - nao existe mais tabela de transicoes duplicada no backend.
 *
 * Formas de uso:
 *   import { domainIntegrations } from './domainAdapter.js';
 *   import { createDomainIntegrations } from './domainAdapter.js';
 *
 *   // Testes com horario controlado (sem alterar o relogio do computador):
 *   const domainTest = createDomainIntegrations({ agora: () => new Date('2026-11-28T10:00:00-03:00') });
 */

import {
  ESTADOS,
  ehEstadoAtivo,
  ehEstadoFinal,
  guicheEstaOcupado,
  obterAtendimentoAtualDoGuiche,
  podeTransitar,
  transitar,
  validarGuicheLivre,
} from '../domain/estados.mjs'
import { ControlePrioridade, ordemDeBusca, prefixoDia } from '../domain/prioridade.mjs'
import {
  ControleExpediente,
  FUSO_HORARIO,
  descartarSenhasAguardando,
  descartarSenhasDiasAnteriores,
  podeConcluirAtendimento,
} from '../domain/expediente.mjs'

export {
  ESTADOS,
  ehEstadoAtivo,
  ehEstadoFinal,
  guicheEstaOcupado,
  obterAtendimentoAtualDoGuiche,
  podeTransitar,
  transitar,
  validarGuicheLivre,
  ControlePrioridade,
  ordemDeBusca,
  prefixoDia,
  ControleExpediente,
  FUSO_HORARIO,
  descartarSenhasAguardando,
  descartarSenhasDiasAnteriores,
  podeConcluirAtendimento,
}

/**
 * Normaliza o retorno das regras oficiais de expediente para a forma
 * `{ permitido, motivo }`.
 *
 * As regras oficiais retornam dois formatos distintos:
 *  - `ControleExpediente.estaAberto()` -> `{ aberto, motivo }`
 *  - `ControleExpediente.podeEmitir()` / `podeChamar()` -> `{ permitido, motivo }`
 *
 * Tratar o resultado como booleano diretamente e um erro silencioso: como
 * `estaAberto()` NUNCA devolve booleano, um `typeof === 'boolean'` faria o
 * codigo cair sempre no ramo alternativo e ignorar o horario oficial.
 *
 * @param {boolean|{aberto?: boolean, permitted?: boolean, permitido?: boolean, motivo?: string}} situacao
 * @returns {{ permitido: boolean, motivo: string|null }}
 */
export function normalizarSituacaoExpediente(situacao) {
  if (typeof situacao === 'boolean') {
    return { permitido: situacao, motivo: null }
  }
  if (!situacao || typeof situacao !== 'object') {
    return {
      permitido: false,
      motivo: 'Nao foi possivel confirmar o estado do expediente.',
    }
  }
  const bruto = situacao.permitido !== undefined
    ? situacao.permitido
    : situacao.aberto !== undefined
      ? situacao.aberto
      : situacao.permitted
  return { permitido: Boolean(bruto), motivo: situacao.motivo ?? null }
}

/**
 * Cria as integracoes de dominio com opcoes personalizadas.
 * Util para testes que precisam injetar um horario controlado.
 *
 * @param {Object}   [opcoes]
 * @param {() => Date} [opcoes.agora] - Funcao que retorna a data/hora atual.
 * @param {string}   [opcoes.fusoHorario] - Fuso horario IANA (padrao: America/Recife).
 * @param {() => string} [opcoes.obterDia] - Funcao que retorna o dia (YYMMDD) usado
 *   pela maquina de prioridade (padrao: `prefixoDia()` no fuso America/Recife).
 * @returns {Object} Integracoes de dominio expostas aos servicos.
 */
export function createDomainIntegrations({ agora, fusoHorario, obterDia } = {}) {
  const controleExpediente = new ControleExpediente({ agora, fusoHorario })
  const controlePrioridade = new ControlePrioridade({ obterDia })

  return {
    // --- Modulo oficial de estados (src/domain/estados.mjs) ---
    ESTADOS,
    podeTransitar,
    transitar,
    ehEstadoAtivo,
    ehEstadoFinal,
    guicheEstaOcupado,
    obterAtendimentoAtualDoGuiche,
    validarGuicheLivre,

    // --- Modulo oficial de prioridade (src/domain/prioridade.mjs) ---
    ControlePrioridade,
    controlePrioridade,
    ordemDeBusca,
    prefixoDia,

    // --- Modulo oficial de expediente (src/domain/expediente.mjs) ---
    ControleExpediente,
    controleExpediente,
    FUSO_HORARIO,
    descartarSenhasAguardando,
    descartarSenhasDiasAnteriores,
    podeConcluirAtendimento,

    /**
     * Situacao completa do expediente (horario + encerramento manual).
     * Retorna `{ aberto, motivo }` conforme `ControleExpediente.estaAberto()`.
     */
    verificarExpedienteAberto: () => controleExpediente.estaAberto(),

    /**
     * Permissao de emissao (RN19, RN29).
     * Retorna `{ permitido, motivo }` conforme `ControleExpediente.podeEmitir()`.
     */
    verificarExpedientePodeEmitir: () => controleExpediente.podeEmitir(),

    /**
     * Permissao de chamada de nova senha (RN19, RN29).
     * Retorna `{ permitido, motivo }` conforme `ControleExpediente.podeChamar()`.
     */
    verificarExpedientePodeChamar: () => controleExpediente.podeChamar(),
  }
}

/**
 * Integracoes de dominio com horario real (new Date()) para producao.
 * Este e o unico ponto que usa o relogio do sistema; testes devem injetar
 * `createDomainIntegrations({ agora })` para nao depender do horario de execucao.
 */
export const domainIntegrations = createDomainIntegrations()
