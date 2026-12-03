import { useCallback, useEffect, useRef, useState } from 'react'
import {
  atualizarGuiche,
  atualizarUsuario,
  criarGuiche,
  criarUsuario,
  definirStatusUsuario,
  listarGuiches,
  listarUsuarios,
} from '../services/api.js'
import AvisoConexao from '../components/AvisoConexao.jsx'
import Mensagem from '../components/Mensagem.jsx'
import TabelaDados from '../components/TabelaDados.jsx'
import { formatarPerfil } from '../utils/formatacao.js'
import './Cadastros.css'

/*
 * Cadastros administrativos (RF24) - acesso exclusivo do gestor.
 *
 * Usuarios: listagem, cadastro de atendente, alteracao de dados,
 * ativacao/desativacao e definicao de perfil (o backend garante um unico
 * gestor ativo). Guiches: listagem, cadastro, alteracao de numero/descricao
 * e ativacao/desativacao.
 *
 * O backend nao oferece exclusao fisica; por isso as telas trabalham apenas
 * com ativacao/desativacao. Hashes de senha nunca sao exibidos e a senha so
 * e pedida no formulario (obrigatoria no cadastro, opcional na edicao).
 */

const FORM_USUARIO_VAZIO = { nome: '', login: '', email: '', senha: '', perfil: 'atendente' }
const FORM_GUICE_VAZIO = { numero: '', descricao: '', ativo: true }

function Cadastros() {
  const [secao, setSecao] = useState('usuarios')

  return (
    <section className="cadastros pagina">
      <div className="cadastros-topo">
        <h2>Cadastros</h2>
        <p>Área restrita ao gestor: usuários e guichês do laboratório.</p>
      </div>

      <div className="cadastros-abas" role="tablist" aria-label="Tipo de cadastro">
        <button
          type="button"
          role="tab"
          aria-selected={secao === 'usuarios'}
          className={`cadastros-aba${secao === 'usuarios' ? ' ativa' : ''}`}
          onClick={() => setSecao('usuarios')}
        >
          Usuários
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={secao === 'guiches'}
          className={`cadastros-aba${secao === 'guiches' ? ' ativa' : ''}`}
          onClick={() => setSecao('guiches')}
        >
          Guichês
        </button>
      </div>

      {secao === 'usuarios' ? <CadastroUsuarios /> : <CadastroGuiches />}
    </section>
  )
}

function CadastroUsuarios() {
  const [usuarios, setUsuarios] = useState([])
  const [erro, setErro] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [mensagem, setMensagem] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [processandoId, setProcessandoId] = useState(null)
  const [editandoId, setEditandoId] = useState(null)
  const [form, setForm] = useState(FORM_USUARIO_VAZIO)
  const campoNome = useRef(null)

  const carregar = useCallback(async () => {
    try {
      setUsuarios(await listarUsuarios())
      setErro(null)
    } catch (e) {
      setErro(e)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    const id = setTimeout(carregar, 0)
    return () => clearTimeout(id)
  }, [carregar])

  function alterar(campo, valor) {
    setForm((atual) => ({ ...atual, [campo]: valor }))
  }

  function iniciarEdicao(usuario) {
    setEditandoId(usuario.id)
    setForm({
      nome: usuario.nome ?? '',
      login: usuario.login ?? '',
      email: usuario.email ?? '',
      senha: '',
      perfil: String(usuario.perfil ?? 'atendente').toLowerCase(),
    })
    setMensagem(null)
    campoNome.current?.focus()
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setForm(FORM_USUARIO_VAZIO)
  }

  async function salvar(evento) {
    evento.preventDefault()
    setSalvando(true)
    setMensagem(null)
    try {
      if (editandoId) {
        const dados = {
          nome: form.nome,
          email: form.email ? form.email : null,
          perfil: form.perfil,
        }
        if (form.senha) dados.senha = form.senha
        const atualizado = await atualizarUsuario(editandoId, dados)
        setMensagem({ tipo: 'sucesso', texto: `Usuário ${atualizado?.nome ?? form.nome} atualizado.` })
      } else {
        const criado = await criarUsuario(form)
        setMensagem({ tipo: 'sucesso', texto: `Usuário ${criado?.nome ?? form.nome} cadastrado.` })
      }
      cancelarEdicao()
      await carregar()
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: e.message })
    } finally {
      setSalvando(false)
    }
  }

  async function alternarStatus(usuario) {
    const acao = usuario.ativo ? 'desativar' : 'ativar'
    if (
      usuario.ativo &&
      !window.confirm(`Desativar o usuário ${usuario.nome}? Ele perderá o acesso ao sistema.`)
    ) {
      return
    }
    setProcessandoId(usuario.id)
    setMensagem(null)
    try {
      await definirStatusUsuario(usuario.id, !usuario.ativo)
      setMensagem({ tipo: 'sucesso', texto: `Usuário ${usuario.nome} ${usuario.ativo ? 'desativado' : 'ativado'}.` })
      await carregar()
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: `Não foi possível ${acao} o usuário: ${e.message}` })
    } finally {
      setProcessandoId(null)
    }
  }

  const colunas = [
    { chave: 'nome', titulo: 'Nome' },
    { chave: 'login', titulo: 'Login' },
    { chave: 'email', titulo: 'E-mail', render: (u) => u.email || '—' },
    { chave: 'perfil', titulo: 'Perfil', render: (u) => formatarPerfil(u.perfil) },
    {
      chave: 'ativo',
      titulo: 'Situação',
      render: (u) => (
        <span className={`cadastros-situacao${u.ativo ? ' ativa' : ' inativa'}`}>
          {u.ativo ? 'Ativo' : 'Inativo'}
        </span>
      ),
    },
    {
      chave: 'acoes',
      titulo: 'Ações',
      render: (u) => (
        <span className="cadastros-acoes">
          <button type="button" className="cadastros-link" onClick={() => iniciarEdicao(u)}>
            Editar
          </button>
          <button
            type="button"
            className={`cadastros-link${u.ativo ? ' perigo' : ''}`}
            onClick={() => alternarStatus(u)}
            disabled={processandoId === u.id}
          >
            {u.ativo ? 'Desativar' : 'Ativar'}
          </button>
        </span>
      ),
    },
  ]

  return (
    <>
      <AvisoConexao erro={erro} />

      <form className="cadastros-form" onSubmit={salvar} aria-labelledby="titulo-form-usuario">
        <h3 id="titulo-form-usuario">{editandoId ? 'Editar usuário' : 'Novo usuário'}</h3>

        <div className="cadastros-campos">
          <label>
            Nome *
            <input
              ref={campoNome}
              value={form.nome}
              onChange={(e) => alterar('nome', e.target.value)}
              required
              autoComplete="off"
            />
          </label>
          <label>
            Login *
            <input
              value={form.login}
              onChange={(e) => alterar('login', e.target.value)}
              required={!editandoId}
              disabled={Boolean(editandoId)}
              autoComplete="off"
              aria-describedby={editandoId ? 'login-ajuda' : undefined}
            />
            {editandoId && (
              <small id="login-ajuda" className="cadastros-ajuda">
                O login não pode ser alterado.
              </small>
            )}
          </label>
          <label>
            E-mail
            <input
              type="email"
              value={form.email}
              onChange={(e) => alterar('email', e.target.value)}
              autoComplete="off"
            />
          </label>
          <label>
            {editandoId ? 'Nova senha' : 'Senha *'}
            <input
              type="password"
              value={form.senha}
              onChange={(e) => alterar('senha', e.target.value)}
              required={!editandoId}
              minLength={6}
              autoComplete="new-password"
              aria-describedby="senha-ajuda"
            />
            <small id="senha-ajuda" className="cadastros-ajuda">
              {editandoId ? 'Deixe em branco para manter a senha atual.' : 'Mínimo de 6 caracteres.'}
            </small>
          </label>
          <label>
            Perfil *
            <select value={form.perfil} onChange={(e) => alterar('perfil', e.target.value)}>
              <option value="atendente">Atendente</option>
              <option value="gestor">Gestor</option>
            </select>
          </label>
        </div>

        <div className="cadastros-form-acoes">
          <button type="submit" className="botao-primario" disabled={salvando}>
            {salvando ? 'Salvando...' : editandoId ? 'Salvar alterações' : 'Cadastrar usuário'}
          </button>
          {editandoId && (
            <button type="button" className="botao-secundario" onClick={cancelarEdicao} disabled={salvando}>
              Cancelar
            </button>
          )}
        </div>
      </form>

      <div aria-live="polite">
        {mensagem && (
          <Mensagem tipo={mensagem.tipo} onFechar={() => setMensagem(null)}>
            {mensagem.texto}
          </Mensagem>
        )}
      </div>

      <h3>Usuários cadastrados</h3>
      {carregando ? (
        <p className="cadastros-carregando" role="status">Carregando usuários...</p>
      ) : (
        <TabelaDados colunas={colunas} linhas={usuarios} vazio="Nenhum usuário cadastrado." />
      )}

      <p className="cadastros-nota">
        O sistema permite apenas um gestor ativo por vez; para trocar o gestor, altere o perfil do atual e
        depois promova o novo usuário. Usuários não são excluídos: eles são desativados e mantêm o histórico
        de auditoria.
      </p>
    </>
  )
}

function CadastroGuiches() {
  const [guiches, setGuiches] = useState([])
  const [erro, setErro] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [mensagem, setMensagem] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [processandoId, setProcessandoId] = useState(null)
  const [editandoId, setEditandoId] = useState(null)
  const [form, setForm] = useState(FORM_GUICE_VAZIO)
  const campoNumero = useRef(null)

  const carregar = useCallback(async () => {
    try {
      setGuiches(await listarGuiches())
      setErro(null)
    } catch (e) {
      setErro(e)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    const id = setTimeout(carregar, 0)
    return () => clearTimeout(id)
  }, [carregar])

  function alterar(campo, valor) {
    setForm((atual) => ({ ...atual, [campo]: valor }))
  }

  function iniciarEdicao(guiche) {
    setEditandoId(guiche.id)
    setForm({
      numero: String(guiche.numero ?? ''),
      descricao: guiche.descricao ?? '',
      ativo: Boolean(guiche.ativo),
    })
    setMensagem(null)
    campoNumero.current?.focus()
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setForm(FORM_GUICE_VAZIO)
  }

  async function salvar(evento) {
    evento.preventDefault()
    setSalvando(true)
    setMensagem(null)
    try {
      const dados = {
        numero: Number(form.numero),
        descricao: form.descricao ? form.descricao : null,
        ativo: form.ativo,
      }
      if (editandoId) {
        const atualizado = await atualizarGuiche(editandoId, dados)
        setMensagem({ tipo: 'sucesso', texto: `Guichê ${atualizado?.numero ?? dados.numero} atualizado.` })
      } else {
        const criado = await criarGuiche(dados)
        setMensagem({ tipo: 'sucesso', texto: `Guichê ${criado?.numero ?? dados.numero} cadastrado.` })
      }
      cancelarEdicao()
      await carregar()
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: e.message })
    } finally {
      setSalvando(false)
    }
  }

  async function alternarStatus(guiche) {
    if (
      guiche.ativo &&
      !window.confirm(
        `Desativar o guichê ${guiche.numero}? Ele deixará de aparecer para os atendentes${
          guiche.atendenteNome ? ` (atualmente em uso por ${guiche.atendenteNome})` : ''
        }.`,
      )
    ) {
      return
    }
    setProcessandoId(guiche.id)
    setMensagem(null)
    try {
      await atualizarGuiche(guiche.id, { ativo: !guiche.ativo })
      setMensagem({ tipo: 'sucesso', texto: `Guichê ${guiche.numero} ${guiche.ativo ? 'desativado' : 'ativado'}.` })
      await carregar()
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: e.message })
    } finally {
      setProcessandoId(null)
    }
  }

  const colunas = [
    { chave: 'numero', titulo: 'Número' },
    { chave: 'descricao', titulo: 'Descrição', render: (g) => g.descricao || '—' },
    { chave: 'atendenteNome', titulo: 'Em uso por', render: (g) => g.atendenteNome || '—' },
    {
      chave: 'ativo',
      titulo: 'Situação',
      render: (g) => (
        <span className={`cadastros-situacao${g.ativo ? ' ativa' : ' inativa'}`}>
          {g.ativo ? 'Ativo' : 'Inativo'}
        </span>
      ),
    },
    {
      chave: 'acoes',
      titulo: 'Ações',
      render: (g) => (
        <span className="cadastros-acoes">
          <button type="button" className="cadastros-link" onClick={() => iniciarEdicao(g)}>
            Editar
          </button>
          <button
            type="button"
            className={`cadastros-link${g.ativo ? ' perigo' : ''}`}
            onClick={() => alternarStatus(g)}
            disabled={processandoId === g.id}
          >
            {g.ativo ? 'Desativar' : 'Ativar'}
          </button>
        </span>
      ),
    },
  ]

  return (
    <>
      <AvisoConexao erro={erro} />

      <form className="cadastros-form" onSubmit={salvar} aria-labelledby="titulo-form-guiche">
        <h3 id="titulo-form-guiche">{editandoId ? 'Editar guichê' : 'Novo guichê'}</h3>

        <div className="cadastros-campos">
          <label>
            Número *
            <input
              ref={campoNumero}
              type="number"
              min="1"
              step="1"
              value={form.numero}
              onChange={(e) => alterar('numero', e.target.value)}
              required
            />
          </label>
          <label className="cadastros-campo-largo">
            Descrição
            <input
              value={form.descricao}
              onChange={(e) => alterar('descricao', e.target.value)}
              placeholder={`Guichê ${String(form.numero || '').padStart(2, '0')}`}
              autoComplete="off"
            />
          </label>
          <label className="cadastros-checkbox">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => alterar('ativo', e.target.checked)}
            />
            Guichê ativo
          </label>
        </div>

        <div className="cadastros-form-acoes">
          <button type="submit" className="botao-primario" disabled={salvando}>
            {salvando ? 'Salvando...' : editandoId ? 'Salvar alterações' : 'Cadastrar guichê'}
          </button>
          {editandoId && (
            <button type="button" className="botao-secundario" onClick={cancelarEdicao} disabled={salvando}>
              Cancelar
            </button>
          )}
        </div>
      </form>

      <div aria-live="polite">
        {mensagem && (
          <Mensagem tipo={mensagem.tipo} onFechar={() => setMensagem(null)}>
            {mensagem.texto}
          </Mensagem>
        )}
      </div>

      <h3>Guichês cadastrados</h3>
      {carregando ? (
        <p className="cadastros-carregando" role="status">Carregando guichês...</p>
      ) : (
        <TabelaDados colunas={colunas} linhas={guiches} vazio="Nenhum guichê cadastrado." />
      )}

      <p className="cadastros-nota">
        O número identifica o guichê no painel e no terminal; o cadastro não pode ser excluído para preservar o
        histórico de atendimentos. Desative o guichê quando ele não for mais utilizado.
      </p>
    </>
  )
}

export default Cadastros
