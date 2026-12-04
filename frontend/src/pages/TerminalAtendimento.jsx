import { useCallback, useEffect, useRef, useState } from 'react'
import {
  atendimentoAtual,
  chamarNovamente,
  chamarProxima,
  encerrarExpediente,
  finalizarAtendimento,
  iniciarAtendimento,
  liberarGuiche,
  listarGuiches,
  ocuparGuiche,
  reabrirExpediente,
  registrarNaoComparecimento,
  resumoFila,
} from '../services/api.js'
import { useAtualizacaoAutomatica } from '../hooks/useAtualizacaoAutomatica.js'
import AvisoConexao from '../components/AvisoConexao.jsx'
import BadgeTipo from '../components/BadgeTipo.jsx'
import CartaoIndicador from '../components/CartaoIndicador.jsx'
import Mensagem from '../components/Mensagem.jsx'
import { STATUS_SENHA, TIPOS_SENHA, formatarHora } from '../utils/formatacao.js'
import './TerminalAtendimento.css'

/*
 * Terminal do Agente Atendente (AA) no guiche.
 *
 * Fluxo: selecionar guiche cadastrado -> ocupar -> Chamar proxima ->
 * (Chamar novamente) -> Iniciar -> Finalizar.
 * Apos a segunda chamada sem comparecimento: Registrar "Nao compareceu".
 *
 * Os guiches vem de GET /api/guiches?ativos=true; o ID usado nas demais
 * rotas e o ID real do banco (nunca o numero exibido ao usuario).
 * O atendente pode liberar ou trocar de guiche quando nao ha atendimento
 * ativo, e o guiche e liberado automaticamente ao sair da tela.
 */

function ehMeuGuiche(guiche, sessao) {
  if (!guiche?.atendenteAtualId) return false
  if (sessao?.id != null && Number(guiche.atendenteAtualId) === Number(sessao.id)) return true
  return Boolean(guiche.atendenteLogin) && guiche.atendenteLogin === sessao?.usuario
}

function TerminalAtendimento({ sessao }) {
  const [guiche, setGuiche] = useState(null)
  const [guiches, setGuiches] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(null)
  const [mensagem, setMensagem] = useState(null)
  const [ocupandoId, setOcupandoId] = useState(null)
  const [temAtendimento, setTemAtendimento] = useState(false)

  // Refs usados na limpeza (sair da tela) sem recriar o efeito a cada render.
  const montadoRef = useRef(false)
  const guicheRef = useRef(null)
  const atendimentoRef = useRef(false)

  useEffect(() => {
    guicheRef.current = guiche
  }, [guiche])

  useEffect(() => {
    atendimentoRef.current = temAtendimento
  }, [temAtendimento])

  // Libera o guiche ao sair da tela, desde que nao haja atendimento em andamento.
  // O pequeno atraso evita liberar no ciclo de montagem/desmontagem do StrictMode.
  useEffect(() => {
    const id = setTimeout(() => {
      montadoRef.current = true
    }, 0)
    return () => {
      clearTimeout(id)
      const alocado = guicheRef.current
      if (montadoRef.current && alocado && !atendimentoRef.current) {
        liberarGuiche(alocado.id).catch(() => {})
      }
    }
  }, [])

  const carregarGuiches = useCallback(async () => {
    try {
      setGuiches(await listarGuiches({ ativos: true }))
      setErro(null)
    } catch (e) {
      setErro(e)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    const id = setTimeout(carregarGuiches, 0)
    return () => clearTimeout(id)
  }, [carregarGuiches])

  async function selecionarGuiche(alvo) {
    setOcupandoId(alvo.id)
    setMensagem(null)
    try {
      await ocuparGuiche(alvo.id)
      setGuiche(alvo)
      setTemAtendimento(false)
      await carregarGuiches()
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: e.message })
      await carregarGuiches()
    } finally {
      setOcupandoId(null)
    }
  }

  async function liberarGuicheAtual() {
    const alvo = guiche
    if (!alvo) return
    setOcupandoId(alvo.id)
    setMensagem(null)
    try {
      await liberarGuiche(alvo.id)
      setGuiche(null)
      setTemAtendimento(false)
      setMensagem({ tipo: 'sucesso', texto: `Guichê ${alvo.numero} liberado.` })
      await carregarGuiches()
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: e.message })
    } finally {
      setOcupandoId(null)
    }
  }

  if (!guiche) {
    const meuGuiche = guiches.find((g) => ehMeuGuiche(g, sessao))
    return (
      <section className="terminal pagina">
        <h2>Terminal de atendimento</h2>
        <p>Olá, {sessao.nome}. Selecione o guichê em que você está atendendo:</p>

        <AvisoConexao erro={erro} />
        {mensagem && (
          <Mensagem tipo={mensagem.tipo} onFechar={() => setMensagem(null)}>
            {mensagem.texto}
          </Mensagem>
        )}

        {meuGuiche && (
          <Mensagem tipo="info">
            Você já está alocado no guichê {meuGuiche.numero}.
            <button
              type="button"
              className="botao-secundario terminal-acao-inline"
              onClick={() => selecionarGuiche(meuGuiche)}
              disabled={ocupandoId !== null}
            >
              Entrar neste guichê
            </button>
          </Mensagem>
        )}

        {carregando ? (
          <p className="terminal-carregando" role="status">
            Carregando guichês cadastrados...
          </p>
        ) : guiches.length === 0 ? (
          <Mensagem tipo="info">
            Nenhum guichê ativo cadastrado. Peça ao gestor para cadastrar ou ativar um guichê.
          </Mensagem>
        ) : (
          <div className="terminal-guiches">
            {guiches.map((g) => {
              const meu = ehMeuGuiche(g, sessao)
              const ocupado = Boolean(g.atendenteAtualId) && !meu
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`terminal-guiche-botao${meu ? ' terminal-guiche-meu' : ''}`}
                  onClick={() => selecionarGuiche(g)}
                  disabled={ocupado || ocupandoId !== null}
                  aria-label={
                    ocupado
                      ? `Guichê ${g.numero} em uso por ${g.atendenteNome ?? 'outro atendente'}`
                      : `Selecionar guichê ${g.numero}`
                  }
                >
                  <span className="terminal-guiche-numero">Guichê {g.numero}</span>
                  {g.descricao && <span className="terminal-guiche-descricao">{g.descricao}</span>}
                  <span className={`terminal-guiche-situacao${ocupado ? ' ocupado' : ''}`}>
                    {ocupado
                      ? `Em uso — ${g.atendenteNome ?? 'outro atendente'}`
                      : meu
                        ? 'Em uso por você'
                        : ocupandoId === g.id
                          ? 'Ocupando...'
                          : 'Livre'}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        <button type="button" className="botao-secundario terminal-atualizar" onClick={carregarGuiches}>
          Atualizar guichês
        </button>
      </section>
    )
  }

  return (
    <PainelGuiche
      guiche={guiche}
      sessao={sessao}
      onTrocarGuiche={liberarGuicheAtual}
      onAtendimentoAtivoChange={setTemAtendimento}
      ocupando={ocupandoId !== null}
      onAtualizarGuiches={carregarGuiches}
    />
  )
}

function PainelGuiche({
  guiche,
  sessao,
  onTrocarGuiche,
  onAtendimentoAtivoChange,
  ocupando,
  onAtualizarGuiches,
}) {
  const buscarFila = useCallback(() => resumoFila(), [])
  const buscarAtual = useCallback(() => atendimentoAtual(guiche.id), [guiche.id])
  const fila = useAtualizacaoAutomatica(buscarFila, 2000)
  const atual = useAtualizacaoAutomatica(buscarAtual, 2000)

  const [mensagem, setMensagem] = useState(null)
  const [processando, setProcessando] = useState(false)

  const senha = atual.dados
  const resumo = fila.dados

  useEffect(() => {
    onAtendimentoAtivoChange(Boolean(senha))
  }, [senha, onAtendimentoAtivoChange])

  async function executar(acao, textoSucesso) {
    setProcessando(true)
    setMensagem(null)
    try {
      const resultado = await acao()
      setMensagem({ tipo: 'sucesso', texto: textoSucesso(resultado) })
      await Promise.all([fila.recarregar(), atual.recarregar(), onAtualizarGuiches()])
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: e.message })
    } finally {
      setProcessando(false)
    }
  }

  function handleEncerrarExpediente() {
    if (!window.confirm('Encerrar o expediente? As senhas que ainda estão na fila serão descartadas.')) return
    executar(
      encerrarExpediente,
      (r) => `Expediente encerrado. ${r.descartadas ?? 0} senha(s) descartada(s). Novas chamadas bloqueadas.`,
    )
  }

  function handleReabrirExpediente() {
    if (!window.confirm('Reabrir o expediente de hoje? Novas emissões e chamadas voltarão a ser permitidas.')) return
    executar(reabrirExpediente, () => 'Expediente reaberto.')
  }

  return (
    <section className="terminal pagina">
      <div className="terminal-topo">
        <div>
          <h2>Guichê {guiche.numero}</h2>
          <p>
            {guiche.descricao && <span className="terminal-descricao">{guiche.descricao} · </span>}
            Atendente: <strong>{sessao.nome}</strong>
          </p>
        </div>
        <button
          type="button"
          className="botao-secundario"
          onClick={onTrocarGuiche}
          disabled={!!senha || processando || ocupando}
          title={senha ? 'Finalize ou registre o não comparecimento antes de liberar o guichê.' : undefined}
        >
          Liberar / trocar guichê
        </button>
      </div>

      <AvisoConexao erro={fila.erro || atual.erro} />

      {resumo && !resumo.expedienteAberto && (
        <Mensagem tipo="info">{resumo.motivoExpediente} Atendimentos já chamados podem ser concluídos.</Mensagem>
      )}

      <div className="terminal-indicadores">
        <CartaoIndicador titulo="Total na fila" valor={resumo?.total ?? '—'} destaque />
        <CartaoIndicador titulo="Prioritárias (SP)" valor={resumo?.SP ?? '—'} />
        <CartaoIndicador titulo="Exames (SE)" valor={resumo?.SE ?? '—'} />
        <CartaoIndicador titulo="Gerais (SG)" valor={resumo?.SG ?? '—'} />
      </div>

      <div className="terminal-atendimento">
        {senha ? (
          <>
            <div className="terminal-senha">
              <span className="terminal-label">Senha atual</span>
              <strong>{senha.numero}</strong>
              <span>
                <BadgeTipo tipo={senha.tipo} /> {TIPOS_SENHA[senha.tipo]?.nome}
              </span>
              <span className={`terminal-status terminal-status-${senha.status.toLowerCase()}`}>
                {STATUS_SENHA[senha.status]}
              </span>
              <ul className="terminal-tempos">
                {senha.chamadas.map((c, i) => (
                  <li key={c}>
                    {i + 1}ª chamada: {formatarHora(c)}
                  </li>
                ))}
                {senha.inicioEm && <li>Início do atendimento: {formatarHora(senha.inicioEm)}</li>}
              </ul>
            </div>

            <div className="terminal-acoes">
              {(senha.status === 'CHAMADA' || senha.status === 'CHAMADA_NOVAMENTE') && (
                <button
                  type="button"
                  className="botao-primario"
                  disabled={processando}
                  onClick={() =>
                    executar(() => iniciarAtendimento(senha.id), (s) => `Atendimento da senha ${s.numero} iniciado.`)
                  }
                >
                  Iniciar atendimento
                </button>
              )}
              {senha.status === 'CHAMADA' && (
                <button
                  type="button"
                  className="botao-secundario"
                  disabled={processando}
                  onClick={() =>
                    executar(() => chamarNovamente(senha.id), (s) => `Senha ${s.numero} chamada novamente (última chamada).`)
                  }
                >
                  Chamar novamente
                </button>
              )}
              {senha.status === 'CHAMADA_NOVAMENTE' && (
                <button
                  type="button"
                  className="botao-perigo"
                  disabled={processando}
                  onClick={() =>
                    executar(
                      () => registrarNaoComparecimento(senha.id),
                      (s) => `Senha ${s.numero} registrada como não compareceu.`,
                    )
                  }
                >
                  Não compareceu
                </button>
              )}
              {senha.status === 'EM_ATENDIMENTO' && (
                <button
                  type="button"
                  className="botao-primario"
                  disabled={processando}
                  onClick={() =>
                    executar(() => finalizarAtendimento(senha.id), (s) => `Atendimento da senha ${s.numero} finalizado.`)
                  }
                >
                  Finalizar atendimento
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="terminal-livre">
            <p>Guichê livre. Chame a próxima senha conforme a regra de prioridade.</p>
            <button
              type="button"
              className="botao-primario botao-grande"
              disabled={processando || !resumo?.total || !resumo?.expedienteAberto}
              onClick={() =>
                executar(
                  () => chamarProxima(guiche.id),
                  (s) => `Senha ${s.numero} chamada para o guichê ${s.guicheNumero ?? guiche.numero}.`,
                )
              }
            >
              Chamar próxima senha
            </button>
          </div>
        )}
      </div>

      {mensagem && (
        <Mensagem tipo={mensagem.tipo} onFechar={() => setMensagem(null)}>
          {mensagem.texto}
        </Mensagem>
      )}

      {sessao.perfil === 'GESTOR' && (
        <div className="terminal-gestor">
          <h3>Ações do gestor</h3>
          {resumo?.expedienteEncerrado ? (
            <button type="button" className="botao-secundario" disabled={processando} onClick={handleReabrirExpediente}>
              Reabrir expediente
            </button>
          ) : (
            <button type="button" className="botao-perigo" disabled={processando} onClick={handleEncerrarExpediente}>
              Encerrar expediente e descartar fila
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export default TerminalAtendimento
