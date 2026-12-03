import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TIPOS_SENHA } from '../utils/formatacao.js'

/*
 * Anuncio por audio do painel publico (RF14 / RNF22).
 *
 * Regras:
 *  - Nao anuncia chamadas antigas no carregamento inicial do painel: a
 *    primeira carga apenas marca as chamadas existentes como processadas.
 *  - Anuncia somente quando uma nova chamada/rechamada aparece.
 *  - A chave de controle e `id:quantidadeDeChamadas`, portanto a segunda
 *    chamada da mesma senha e um evento novo; a mesma chamada repetida pelo
 *    polling automatico nao e anunciada de novo.
 *  - Diferencia a chamada inicial da rechamada ("Ultima chamada").
 *  - Falhas de sintese de voz nunca interrompem o painel.
 */

const DIGITOS = {
  0: 'zero',
  1: 'um',
  2: 'dois',
  3: 'três',
  4: 'quatro',
  5: 'cinco',
  6: 'seis',
  7: 'sete',
  8: 'oito',
  9: 'nove',
}

export function suportaSinteseDeVoz() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  )
}

function falarDigitos(valor) {
  return String(valor)
    .split('')
    .map((d) => DIGITOS[d] ?? d)
    .join(', ')
}

/** Converte "261203-SP001" em "dois, seis, um, dois, zero, três. S P zero zero um". */
export function numeroParaFala(numero) {
  const texto = String(numero ?? '').trim()
  const partes = texto.split('-')
  if (partes.length !== 2) return texto
  const [data, codigo] = partes
  const tipo = codigo.slice(0, 2)
  const sequencia = codigo.slice(2)
  const dataFalada = falarDigitos(data)
  const tipoFalado = tipo.split('').join(' ')
  return `${dataFalada}. ${tipoFalado} ${falarDigitos(sequencia)}`
}

export function ehRechamada(chamada) {
  const chamadas = Array.isArray(chamada?.chamadas) ? chamada.chamadas.length : 0
  return chamada?.status === 'CHAMADA_NOVAMENTE' || chamadas >= 2
}

/** Texto anunciado: numero, tipo, guiche e "Ultima chamada" na rechamada. */
export function textoDoAnuncio(chamada) {
  if (!chamada) return ''
  const tipo = TIPOS_SENHA[chamada.tipo]?.nome ?? chamada.tipo ?? ''
  const guiche = chamada.guicheNumero ?? chamada.guiche
  const prefixo = ehRechamada(chamada) ? 'Última chamada. ' : ''
  return `${prefixo}Senha ${numeroParaFala(chamada.numero)}. ${tipo}. Guichê ${guiche}.`
}

function chaveDaChamada(chamada) {
  if (!chamada) return null
  const quantidade = Array.isArray(chamada.chamadas) ? chamada.chamadas.length : 0
  return `${chamada.id}:${quantidade}`
}

/**
 * @param {Array|null} chamadas Lista de chamadas do painel (mais recente primeiro).
 *   Use `null` enquanto os dados ainda nao foram carregados.
 */
export function useAnuncioVoz(chamadas) {
  const suportado = useMemo(() => suportaSinteseDeVoz(), [])
  const [ativo, setAtivo] = useState(false)
  const [vozPtBr, setVozPtBr] = useState(null) // null = ainda verificando
  const [falha, setFalha] = useState(null)

  const vozRef = useRef(null)
  const ativoRef = useRef(false)
  const processados = useRef(new Set())
  const inicializado = useRef(false)

  useEffect(() => {
    ativoRef.current = ativo
  }, [ativo])

  // Carrega as vozes (getVoices pode vir vazio ate o evento voiceschanged).
  useEffect(() => {
    if (!suportado) return undefined
    const carregar = () => {
      try {
        const vozes = window.speechSynthesis.getVoices()
        const pt = vozes.find((v) => /^pt[-_]br/i.test(v.lang)) ?? vozes.find((v) => /^pt/i.test(v.lang))
        if (pt) {
          vozRef.current = pt
          setVozPtBr(true)
        } else {
          setVozPtBr(false)
        }
      } catch {
        setVozPtBr(false)
      }
    }
    carregar()
    window.speechSynthesis.addEventListener?.('voiceschanged', carregar)
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', carregar)
  }, [suportado])

  const falar = useCallback((texto) => {
    try {
      const sintese = window.speechSynthesis
      if (!sintese || !texto) return
      const utter = new window.SpeechSynthesisUtterance(texto)
      utter.lang = 'pt-BR'
      if (vozRef.current) utter.voice = vozRef.current
      utter.rate = 0.95
      utter.pitch = 1
      utter.volume = 1
      utter.onerror = (evento) => {
        if (evento?.error && !['interrupted', 'canceled'].includes(evento.error)) {
          setFalha('Não foi possível reproduzir o anúncio de voz neste navegador.')
        }
      }
      sintese.speak(utter)
      setFalha(null)
    } catch {
      setFalha('Não foi possível reproduzir o anúncio de voz neste navegador.')
    }
  }, [])

  // Detecta novas chamadas a cada atualizacao automatica.
  useEffect(() => {
    if (chamadas === null || chamadas === undefined) return
    const lista = Array.isArray(chamadas) ? chamadas : []

    if (!inicializado.current) {
      lista.forEach((c) => {
        const chave = chaveDaChamada(c)
        if (chave) processados.current.add(chave)
      })
      inicializado.current = true
      return
    }

    const novas = lista.filter((c) => {
      const chave = chaveDaChamada(c)
      return chave && !processados.current.has(chave)
    })
    lista.forEach((c) => {
      const chave = chaveDaChamada(c)
      if (chave) processados.current.add(chave)
    })

    if (!ativoRef.current || !suportado || novas.length === 0) return
    // A lista vem da mais recente para a mais antiga: anuncia na ordem real.
    ;[...novas].reverse().forEach((c) => falar(textoDoAnuncio(c)))
  }, [chamadas, suportado, falar])

  // Nao deixa a fala de um painel fechado continuar tocando.
  useEffect(
    () => () => {
      try {
        window.speechSynthesis?.cancel?.()
      } catch {
        // sem suporte: nada a fazer
      }
    },
    [],
  )

  const alternar = useCallback(() => {
    setAtivo((anterior) => {
      const proximo = !anterior
      if (!proximo) {
        try {
          window.speechSynthesis?.cancel?.()
        } catch {
          // sem suporte: nada a fazer
        }
      }
      return proximo
    })
  }, [])

  const anunciarTeste = useCallback(() => {
    falar('Teste de áudio. Senha S P zero zero um. Prioritária. Guichê um.')
  }, [falar])

  return { suportado, ativo, alternar, falha, vozPtBr, anunciarTeste }
}
