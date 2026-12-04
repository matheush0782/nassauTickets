import { listarUltimasChamadas } from '../services/api.js'
import { useAtualizacaoAutomatica } from '../hooks/useAtualizacaoAutomatica.js'
import { ehRechamada, useAnuncioVoz } from '../hooks/useAnuncioVoz.js'
import AvisoConexao from '../components/AvisoConexao.jsx'
import BadgeTipo from '../components/BadgeTipo.jsx'
import Relogio from '../components/Relogio.jsx'
import { TIPOS_SENHA, formatarHora } from '../utils/formatacao.js'
import './PainelChamadas.css'

/*
 * Painel publico de chamadas.
 * Regras: exibe somente as 5 ultimas senhas chamadas e NUNCA a proxima senha.
 * Atualiza automaticamente a cada 2 segundos e anuncia por voz (RF14) apenas
 * as chamadas novas/rechamadas detectadas durante o uso do painel.
 */
function PainelChamadas() {
  const { dados, erro, carregando } = useAtualizacaoAutomatica(listarUltimasChamadas, 2000)

  // `null` enquanto nao ha dados: evita anunciar o historico no carregamento.
  const chamadas = dados ? dados.slice(0, 5) : null
  const audio = useAnuncioVoz(chamadas)

  const lista = chamadas ?? []
  const atual = lista[0] ?? null
  const anteriores = lista.slice(1)

  return (
    <section className="painel pagina">
      <div className="painel-topo">
        <h2>Painel de chamadas</h2>
        <div className="painel-topo-lado">
          <Relogio />
          <div className="painel-audio">
            {audio.suportado ? (
              <>
                <button
                  type="button"
                  className={`painel-audio-botao${audio.ativo ? ' ativo' : ''}`}
                  onClick={audio.alternar}
                  aria-pressed={audio.ativo}
                  title="Ativar ou desativar o anúncio por voz das chamadas"
                >
                  {audio.ativo ? 'Áudio ativado' : 'Áudio desativado'}
                </button>
                {audio.ativo && audio.vozPtBr === false && (
                  <span className="painel-audio-nota">
                    Voz em português não encontrada; será usada a voz padrão do navegador.
                  </span>
                )}
                {audio.ativo && (
                  <button type="button" className="painel-audio-teste" onClick={audio.anunciarTeste}>
                    Ouvir teste
                  </button>
                )}
                {audio.falha && <span className="painel-audio-erro">{audio.falha}</span>}
              </>
            ) : (
              <span className="painel-audio-nota">
                Este navegador não oferece síntese de voz; o painel continua funcionando sem áudio.
              </span>
            )}
          </div>
        </div>
      </div>

      <AvisoConexao erro={erro} />

      <div className="painel-destaque" aria-live="assertive" aria-atomic="true">
        {carregando && !dados ? (
          <div className="painel-vazio">Carregando...</div>
        ) : atual ? (
          <>
            <div className="painel-destaque-info">
              <span className="painel-label">
                {ehRechamada(atual) ? 'Última chamada' : 'Senha chamada'}
              </span>
              <strong className={`painel-senha painel-senha-${atual.tipo.toLowerCase()}`}>
                {atual.numero}
              </strong>
              <span className="painel-tipo">{TIPOS_SENHA[atual.tipo]?.nome}</span>
            </div>
            <div className="painel-guiche">
              <span className="painel-label">Guichê</span>
              <strong className="painel-guiche-numero">{atual.guicheNumero ?? atual.guiche}</strong>
            </div>
          </>
        ) : (
          <div className="painel-vazio">Nenhuma senha chamada ainda.</div>
        )}
      </div>

      <div className="painel-historico">
        <h3>Últimas chamadas</h3>
        {anteriores.length > 0 ? (
          <ul className="painel-lista">
            {anteriores.map((item) => (
              <li key={item.id} className={`painel-item painel-item-${item.tipo.toLowerCase()}`}>
                <span className="painel-item-senha">
                  <BadgeTipo tipo={item.tipo} /> {item.numero}
                  {ehRechamada(item) && <span className="painel-item-rechamada">Última chamada</span>}
                </span>
                <span className="painel-item-meta">
                  Guichê {item.guicheNumero ?? item.guiche} &mdash;{' '}
                  {formatarHora(item.chamadas[item.chamadas.length - 1])}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="painel-historico-vazio">Nenhum histórico disponível.</p>
        )}
      </div>
    </section>
  )
}

export default PainelChamadas
