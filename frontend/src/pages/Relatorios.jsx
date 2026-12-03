import { useCallback, useEffect, useMemo, useState } from 'react'
import { listarEventosAuditoria, listarSenhasDoPeriodo, listarUsuarios } from '../services/api.js'
import BadgeTipo from '../components/BadgeTipo.jsx'
import CartaoIndicador from '../components/CartaoIndicador.jsx'
import Mensagem from '../components/Mensagem.jsx'
import TabelaDados from '../components/TabelaDados.jsx'
import {
  ACOES_AUDITORIA,
  STATUS_SENHA,
  TIPOS_SENHA,
  formatarDataHora,
  formatarDuracao,
  hojeISO,
  rotuloAcaoAuditoria,
} from '../utils/formatacao.js'
import './Relatorios.css'

const ABAS = [
  { id: 'resumo', titulo: 'Resumo' },
  { id: 'detalhado', titulo: 'Detalhado' },
  { id: 'tm', titulo: 'Tempo médio (TM)' },
  { id: 'auditoria', titulo: 'Auditoria' },
  { id: 'desempenho', titulo: 'Desempenho' },
]

// Pagina de eventos de auditoria (o backend nao informa o total).
const LIMITE_EVENTOS = 20

function media(valores) {
  if (valores.length === 0) return null
  return valores.reduce((a, b) => a + b, 0) / valores.length
}

function duracaoAtendimento(s) {
  return s.inicioEm && s.fimEm ? new Date(s.fimEm) - new Date(s.inicioEm) : null
}

function tempoEspera(s) {
  return s.chamadas.length ? new Date(s.chamadas[0]) - new Date(s.emitidaEm) : null
}

// Calcula todos os indicadores a partir da lista de senhas do periodo
function calcularIndicadores(senhas) {
  const atendidas = senhas.filter((s) => s.status === 'ATENDIDA')
  const porTipo = Object.keys(TIPOS_SENHA).map((tipo) => {
    const emitidasTipo = senhas.filter((s) => s.tipo === tipo)
    const atendidasTipo = atendidas.filter((s) => s.tipo === tipo)
    return {
      id: tipo,
      tipo,
      emitidas: emitidasTipo.length,
      atendidas: atendidasTipo.length,
      naoCompareceu: emitidasTipo.filter((s) => s.status === 'NAO_COMPARECEU').length,
      descartadas: emitidasTipo.filter((s) => s.status === 'DESCARTADA').length,
      tm: media(atendidasTipo.map(duracaoAtendimento).filter((v) => v != null)),
      espera: media(emitidasTipo.map(tempoEspera).filter((v) => v != null)),
    }
  })

  const porAtendente = {}
  atendidas.forEach((s) => {
    const chave = s.atendente ?? '—'
    porAtendente[chave] ??= { id: chave, atendente: chave, quantidade: 0, duracoes: [] }
    porAtendente[chave].quantidade++
    porAtendente[chave].duracoes.push(duracaoAtendimento(s))
  })

  return {
    emitidas: senhas.length,
    atendidas: atendidas.length,
    naoCompareceu: senhas.filter((s) => s.status === 'NAO_COMPARECEU').length,
    porTipo,
    tmGeral: media(atendidas.map(duracaoAtendimento).filter((v) => v != null)),
    esperaGeral: media(senhas.map(tempoEspera).filter((v) => v != null)),
    porAtendente: Object.values(porAtendente).map((a) => ({ ...a, tm: media(a.duracoes) })),
  }
}

function exportarCSV(nomeArquivo, colunas, linhas) {
  const escapar = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const conteudo = [
    colunas.map((c) => escapar(c.titulo)).join(';'),
    ...linhas.map((l) => colunas.map((c) => escapar(c.texto ? c.texto(l) : l[c.chave])).join(';')),
  ].join('\n')
  const blob = new Blob([`\uFEFF${conteudo}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  link.click()
  URL.revokeObjectURL(url)
}

function descreverDetalhes(detalhes) {
  if (!detalhes) return ''
  if (typeof detalhes === 'string') return detalhes
  try {
    return JSON.stringify(detalhes)
  } catch {
    return String(detalhes)
  }
}

function Relatorios() {
  const [periodo, setPeriodo] = useState('diario')
  const [data, setData] = useState(hojeISO())
  const [aba, setAba] = useState('resumo')
  const [senhas, setSenhas] = useState([])
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)

  // Auditoria real (GET /api/auditoria)
  const [eventos, setEventos] = useState([])
  const [eventosErro, setEventosErro] = useState('')
  const [eventosCarregando, setEventosCarregando] = useState(false)
  const [eventosOffset, setEventosOffset] = useState(0)
  const [filtroAcao, setFiltroAcao] = useState('')
  const [filtroUsuario, setFiltroUsuario] = useState('')
  const [temMaisEventos, setTemMaisEventos] = useState(false)
  const [usuarios, setUsuarios] = useState([])

  const referencia = periodo === 'mensal' ? data.slice(0, 7) : data

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      setSenhas(await listarSenhasDoPeriodo(periodo, referencia))
    } catch (e) {
      // mantem os ultimos dados validos na tela
      setErro(e.message)
    } finally {
      setCarregando(false)
    }
  }, [periodo, referencia])

  useEffect(() => {
    const id = setTimeout(carregar, 0)
    return () => clearTimeout(id)
  }, [carregar])

  const carregarEventos = useCallback(async () => {
    setEventosCarregando(true)
    setEventosErro('')
    try {
      // Pede um registro a mais para saber se existe pagina seguinte,
      // porque o backend nao devolve o total de eventos.
      const lista = await listarEventosAuditoria({
        limite: LIMITE_EVENTOS + 1,
        offset: eventosOffset,
        acao: filtroAcao || null,
        usuarioId: filtroUsuario || null,
      })
      setTemMaisEventos(lista.length > LIMITE_EVENTOS)
      setEventos(lista.slice(0, LIMITE_EVENTOS))
    } catch (e) {
      setEventosErro(e.message)
    } finally {
      setEventosCarregando(false)
    }
  }, [eventosOffset, filtroAcao, filtroUsuario])

  useEffect(() => {
    if (aba !== 'auditoria') return undefined
    const id = setTimeout(carregarEventos, 0)
    return () => clearTimeout(id)
  }, [aba, carregarEventos])

  // Lista de usuarios apenas para o filtro de auditoria (rota exclusiva do gestor).
  useEffect(() => {
    if (aba !== 'auditoria' || usuarios.length > 0) return
    let ativo = true
    listarUsuarios()
      .then((lista) => {
        if (ativo) setUsuarios(lista)
      })
      .catch(() => {
        if (ativo) setUsuarios([])
      })
    return () => {
      ativo = false
    }
  }, [aba, usuarios.length])

  function alterarFiltroAcao(valor) {
    setFiltroAcao(valor)
    setEventosOffset(0)
  }

  function alterarFiltroUsuario(valor) {
    setFiltroUsuario(valor)
    setEventosOffset(0)
  }

  const ind = useMemo(() => calcularIndicadores(senhas), [senhas])

  const colunasDetalhado = [
    { chave: 'numero', titulo: 'Senha' },
    { chave: 'tipo', titulo: 'Tipo', render: (s) => <BadgeTipo tipo={s.tipo} />, texto: (s) => s.tipo },
    { chave: 'emitidaEm', titulo: 'Emissão', render: (s) => formatarDataHora(s.emitidaEm), texto: (s) => formatarDataHora(s.emitidaEm) },
    {
      chave: 'atendimento',
      titulo: 'Atendimento',
      render: (s) => (s.status === 'ATENDIDA' ? formatarDataHora(s.inicioEm) : ''),
      texto: (s) => (s.status === 'ATENDIDA' ? formatarDataHora(s.inicioEm) : ''),
    },
    {
      chave: 'guiche',
      titulo: 'Guichê',
      render: (s) => (s.status === 'ATENDIDA' ? (s.guicheNumero ?? s.guiche) : ''),
      texto: (s) => (s.status === 'ATENDIDA' ? (s.guicheNumero ?? s.guiche) : ''),
    },
    { chave: 'status', titulo: 'Situação', render: (s) => STATUS_SENHA[s.status], texto: (s) => STATUS_SENHA[s.status] },
  ]

  const colunasAuditoria = [
    { chave: 'criadoEm', titulo: 'Data/hora', render: (e) => formatarDataHora(e.criadoEm), texto: (e) => formatarDataHora(e.criadoEm) },
    { chave: 'usuario', titulo: 'Usuário', render: (e) => e.usuarioNome ?? e.usuarioLogin ?? '—', texto: (e) => e.usuarioNome ?? e.usuarioLogin ?? '' },
    { chave: 'acao', titulo: 'Ação', render: (e) => rotuloAcaoAuditoria(e.acao), texto: (e) => rotuloAcaoAuditoria(e.acao) },
    { chave: 'senhaCodigo', titulo: 'Senha', render: (e) => e.senhaCodigo ?? '—' },
    { chave: 'guicheNumero', titulo: 'Guichê', render: (e) => e.guicheNumero ?? '—' },
    { chave: 'detalhes', titulo: 'Detalhes', render: (e) => <code className="relatorios-detalhes">{descreverDetalhes(e.detalhes)}</code>, texto: (e) => descreverDetalhes(e.detalhes) },
    { chave: 'ipOrigem', titulo: 'IP', render: (e) => e.ipOrigem ?? '—' },
  ]

  const colunasTipo = [
    { chave: 'tipo', titulo: 'Prioridade', render: (l) => <><BadgeTipo tipo={l.tipo} /> {TIPOS_SENHA[l.tipo].nome}</> },
    { chave: 'emitidas', titulo: 'Emitidas' },
    { chave: 'atendidas', titulo: 'Atendidas' },
    { chave: 'naoCompareceu', titulo: 'Não compareceu' },
    { chave: 'descartadas', titulo: 'Descartadas' },
  ]

  const colunasTM = [
    { chave: 'tipo', titulo: 'Prioridade', render: (l) => <><BadgeTipo tipo={l.tipo} /> {TIPOS_SENHA[l.tipo].nome}</> },
    { chave: 'atendidas', titulo: 'Atendimentos' },
    { chave: 'tm', titulo: 'TM real', render: (l) => formatarDuracao(l.tm) },
    { chave: 'espera', titulo: 'Espera média', render: (l) => formatarDuracao(l.espera) },
  ]

  const taxaAtendimento = ind.emitidas ? Math.round((ind.atendidas / ind.emitidas) * 100) : 0
  const taxaAbandono = ind.emitidas ? Math.round((ind.naoCompareceu / ind.emitidas) * 100) : 0

  return (
    <section className="relatorios pagina">
      <div className="relatorios-topo">
        <h2>Relatórios</h2>
        <div className="relatorios-acoes-topo">
          <button type="button" className="botao-secundario" onClick={carregar} disabled={carregando}>
            Atualizar
          </button>
          <button type="button" className="botao-secundario" onClick={() => window.print()}>
            Imprimir
          </button>
        </div>
      </div>

      <form className="relatorios-filtros" onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>Período</legend>
          <label>
            <input type="radio" name="periodo" value="diario" checked={periodo === 'diario'} onChange={() => setPeriodo('diario')} />
            Diário
          </label>
          <label>
            <input type="radio" name="periodo" value="mensal" checked={periodo === 'mensal'} onChange={() => setPeriodo('mensal')} />
            Mensal
          </label>
        </fieldset>
        <label className="relatorios-data">
          {periodo === 'mensal' ? 'Mês' : 'Data'}
          {periodo === 'mensal' ? (
            <input type="month" value={data.slice(0, 7)} onChange={(e) => e.target.value && setData(`${e.target.value}-01`)} />
          ) : (
            <input type="date" value={data} onChange={(e) => e.target.value && setData(e.target.value)} />
          )}
        </label>
      </form>

      <Mensagem tipo="erro">{erro}</Mensagem>
      {carregando && <p className="relatorios-carregando" role="status">Carregando dados do período...</p>}

      <div className="relatorios-abas" role="tablist">
        {ABAS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={aba === a.id}
            className={`relatorios-aba${aba === a.id ? ' ativa' : ''}`}
            onClick={() => setAba(a.id)}
          >
            {a.titulo}
          </button>
        ))}
      </div>

      {aba === 'resumo' && (
        <>
          <div className="relatorios-cartoes">
            <CartaoIndicador titulo="Senhas emitidas" valor={ind.emitidas} destaque />
            <CartaoIndicador titulo="Senhas atendidas" valor={ind.atendidas} />
            <CartaoIndicador titulo="Não compareceram" valor={ind.naoCompareceu} />
            <CartaoIndicador titulo="TM geral" valor={formatarDuracao(ind.tmGeral)} />
          </div>
          <h3>Quantitativo por prioridade</h3>
          <TabelaDados colunas={colunasTipo} linhas={ind.porTipo} />
        </>
      )}

      {aba === 'detalhado' && (
        <>
          <div className="relatorios-linha-acao">
            <h3>Relatório detalhado das senhas</h3>
            <button
              type="button"
              className="botao-secundario"
              onClick={() => exportarCSV(`detalhado-${referencia}.csv`, colunasDetalhado, senhas)}
              disabled={senhas.length === 0}
            >
              Exportar CSV
            </button>
          </div>
          <TabelaDados colunas={colunasDetalhado} linhas={senhas} vazio="Nenhuma senha emitida no período." />
        </>
      )}

      {aba === 'tm' && (
        <>
          <h3>Tempo médio de atendimento por prioridade</h3>
          <p className="relatorios-nota">
            TM de referência: SP 15 min (±5), SG 5 min (±3), SE até 2 min. O TM real é calculado entre o início e a
            finalização de cada atendimento.
          </p>
          <TabelaDados colunas={colunasTM} linhas={ind.porTipo} />
        </>
      )}

      {aba === 'auditoria' && (
        <>
          <div className="relatorios-linha-acao">
            <h3>Auditoria de eventos</h3>
            <button
              type="button"
              className="botao-secundario"
              onClick={() => exportarCSV(`auditoria-${hojeISO()}.csv`, colunasAuditoria, eventos)}
              disabled={eventos.length === 0}
            >
              Exportar CSV
            </button>
          </div>

          <div className="relatorios-filtros relatorios-filtros-auditoria">
            <div className="relatorios-campo">
              <label htmlFor="auditoria-acao">Ação</label>
              <select id="auditoria-acao" value={filtroAcao} onChange={(e) => alterarFiltroAcao(e.target.value)}>
                <option value="">Todas as ações</option>
                {ACOES_AUDITORIA.map((acao) => (
                  <option key={acao} value={acao}>
                    {rotuloAcaoAuditoria(acao)}
                  </option>
                ))}
              </select>
            </div>
            <div className="relatorios-campo">
              <label htmlFor="auditoria-usuario">Usuário</label>
              <select
                id="auditoria-usuario"
                value={filtroUsuario}
                onChange={(e) => alterarFiltroUsuario(e.target.value)}
              >
                <option value="">Todos os usuários</option>
                {usuarios.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome} ({u.login})
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="botao-secundario" onClick={carregarEventos} disabled={eventosCarregando}>
              Atualizar eventos
            </button>
          </div>

          <Mensagem tipo="erro">{eventosErro}</Mensagem>
          {eventosCarregando && <p className="relatorios-carregando" role="status">Carregando eventos de auditoria...</p>}

          <TabelaDados
            colunas={colunasAuditoria}
            linhas={eventos}
            vazio="Nenhum evento de auditoria encontrado para os filtros selecionados."
          />

          <div className="relatorios-paginacao">
            <button
              type="button"
              className="botao-secundario"
              onClick={() => setEventosOffset((o) => Math.max(0, o - LIMITE_EVENTOS))}
              disabled={eventosOffset === 0 || eventosCarregando}
            >
              Página anterior
            </button>
            <span>
              Eventos {eventosOffset + 1}–{eventosOffset + eventos.length}
            </span>
            <button
              type="button"
              className="botao-secundario"
              onClick={() => setEventosOffset((o) => o + LIMITE_EVENTOS)}
              disabled={!temMaisEventos || eventosCarregando}
            >
              Próxima página
            </button>
          </div>

          <p className="relatorios-nota">
            Fonte: eventos registrados pelo backend em <code>auditoria_eventos</code> (GET /api/auditoria).
            O endpoint não oferece filtro por período nem informa o total de registros; por isso os eventos são
            navegados por páginas de {LIMITE_EVENTOS} e filtrados por ação e usuário.
          </p>
        </>
      )}

      {aba === 'desempenho' && (
        <>
          <div className="relatorios-cartoes">
            <CartaoIndicador titulo="Taxa de atendimento" valor={`${taxaAtendimento}%`} detalhe="atendidas / emitidas" destaque />
            <CartaoIndicador titulo="Taxa de abandono" valor={`${taxaAbandono}%`} detalhe="não compareceu / emitidas" />
            <CartaoIndicador titulo="Espera média" valor={formatarDuracao(ind.esperaGeral)} detalhe="emissão até 1ª chamada" />
            <CartaoIndicador titulo="TM geral" valor={formatarDuracao(ind.tmGeral)} detalhe="início até finalização" />
          </div>
          <h3>Atendimentos por atendente</h3>
          <TabelaDados
            colunas={[
              { chave: 'atendente', titulo: 'Atendente' },
              { chave: 'quantidade', titulo: 'Atendimentos' },
              { chave: 'tm', titulo: 'TM', render: (l) => formatarDuracao(l.tm) },
            ]}
            linhas={ind.porAtendente}
            vazio="Nenhum atendimento finalizado no período."
          />
        </>
      )}
    </section>
  )
}

export default Relatorios
