'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { Loader2, Check, CheckCircle2, Link2, Rocket, MessageCircle, Pencil, ClipboardCheck, X, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Copy, ExternalLink, Clock, Briefcase, LayoutGrid, List as ListIcon, Eye, EyeOff, Search, BellRing, Send, RefreshCw } from 'lucide-react'
import { getOnboardingBoard, setOnboardingCheck, concluirOnboarding, gerarLinkCadastro, gerarLinkCadastroLead, abrirFichaObrigo, enviarParaSocietario, type OnboardingCliente } from '@/lib/api'
import { SETORES, itensDoSetor, podeEditarSetor, checksEfetivos, setorConcluido, setorItensCompletos, tudoConcluido, doneKey, ITEM_CADASTRO, type SetorId } from '@/lib/onboarding-checklist'
import { ONBOARDING_CATEGORIAS } from '@/lib/onboarding'
import { useRealtime } from '@/components/sistema/useRealtime'
import AnotacoesModal from '@/components/sistema/AnotacoesModal'
import LeadModal from '@/components/sistema/LeadModal'
import LinkAvulsoModal from '@/components/sistema/LinkAvulsoModal'
const catLabel = (slug: string | null) =>
  ONBOARDING_CATEGORIAS.find(c => c.slug === slug)?.label ?? '—'

const waLink = (tel: string) => `https://wa.me/55${(tel || '').replace(/\D/g, '')}`
// 28/11/2026 (usuário): o botão de WhatsApp abre a conversa no PAINEL DA ELLIZA (link ?abrir=NUMERO, tratado no atuan-guard.js do painel).
// Ctrl+clique (ou botão do meio) continua abrindo o WhatsApp Web.
const PAINEL_ELLIZA = process.env.NEXT_PUBLIC_ELLIZA_PAINEL_URL || 'https://pc-robonauta:4700/admin'
const painelLink = (tel: string) => {
  let d = (tel || '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) d = '55' + d
  return `${PAINEL_ELLIZA}/atendimento?abrir=${d}`
}
const abrirWhats = (e: { ctrlKey: boolean; metaKey: boolean; preventDefault: () => void }, tel: string) => {
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); window.open(waLink(tel), '_blank', 'noopener') }
}

export default function OnboardingPage() {
  const { data: session } = useSession()
  const router = useRouter()
  const role = (session?.user as unknown as { role?: string })?.role ?? ''
  const ehGestor = role === 'admin' || role === 'gerente'

  const [board, setBoard] = useState<OnboardingCliente[] | null>(null)
  const [busca, setBusca] = useState('') // filtro por nome/CNPJ
  const [linkAvulso, setLinkAvulso] = useState(false) // 12/11: link de cadastro avulso (sem comercial)
  const [busy, setBusy] = useState<string | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [concluindo, setConcluindo] = useState<OnboardingCliente | null>(null)
  const [anotacoesLead, setAnotacoesLead] = useState<{ id: string; nome: string } | null>(null)
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set())
  // Itens marcados ficam ocultos; o olho do card mostra todos (feitos e pendentes)
  const [verTodos, setVerTodos] = useState<Set<string>>(new Set())
  // Ordenação dos cards: chegada (padrão = mais recentes) ou andamento (% de itens concluídos). Lembra a escolha.
  const [ordem, setOrdemState] = useState<string>('recentes')
  useEffect(() => { try { const v = localStorage.getItem('onb_ordem'); if (v) setOrdemState(v) } catch { /* sem storage */ } }, [])
  const setOrdem = (v: string) => { setOrdemState(v); try { localStorage.setItem('onb_ordem', v) } catch { /* sem storage */ } }
  // Visão Kanban (cards) ou Lista (tabela própria do onboarding, mesmos clientes do board). Lembra a escolha.
  // Nauta (14/11/2026): Onboarding + Empresas = uma tela só (menu "Empresas"). Aqui é o Kanban;
  // o botão "Lista" leva à carteira do Obrigô. Na Atuan a tela segue como era (lista própria).
  const ehNauta = /nauta/i.test((session?.user as unknown as { empresaAtiva?: { nome?: string } | null })?.empresaAtiva?.nome ?? '')
  const [vista, setVistaState] = useState<'kanban' | 'lista'>('kanban')
  useEffect(() => {
    if (ehNauta) { setVistaState('kanban'); return }
    try { if (localStorage.getItem('onb_vista') === 'lista') setVistaState('lista') } catch { /* sem storage */ }
  }, [ehNauta])
  const setVista = (v: 'kanban' | 'lista') => { setVistaState(v); try { localStorage.setItem('onb_vista', v) } catch { /* sem storage */ } }
  const progresso = (c: OnboardingCliente) => {
    const ck = checksEfetivos(c.checks, c.cadastro_completo)
    const todos = SETORES.flatMap(s => itensDoSetor(s.id, c.onboarding_categoria ?? ''))
    return todos.length ? todos.filter(i => ck.includes(i.key)).length / todos.length : 0
  }
  // Setas nas laterais da tela: avançam/voltam 1 card por clique (além da barra de rolagem)
  const boardRef = useRef<HTMLDivElement>(null)
  const [setas, setSetas] = useState<{ l: number; r: number; esq: boolean; dir: boolean; rola: boolean } | null>(null)
  const atualizarSetas = useCallback(() => {
    const el = boardRef.current
    if (!el) { setSetas(null); return }
    const rc = el.getBoundingClientRect()
    setSetas({
      l: rc.left + 8, r: window.innerWidth - rc.right + 8,
      esq: el.scrollLeft > 4, dir: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      rola: el.scrollWidth > el.clientWidth + 4,
    })
  }, [])
  function moverCard(sentido: 1 | -1) {
    const el = boardRef.current
    if (!el) return
    const cards = Array.from(el.children) as HTMLElement[]
    const passo = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : 340
    const atual = Math.round(el.scrollLeft / passo)
    el.scrollTo({ left: Math.max(0, (atual + sentido) * passo), behavior: 'smooth' })
  }
  useEffect(() => {
    const t = setTimeout(atualizarSetas, 50)
    window.addEventListener('resize', atualizarSetas)
    return () => { clearTimeout(t); window.removeEventListener('resize', atualizarSetas) }
  }, [atualizarSetas, board, ordem, busca])
  const toggleVerTodos = (id: string) => setVerTodos(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleExpandir = (id: string) => setExpandidos(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const load = useCallback(() => { getOnboardingBoard().then(setBoard).catch(() => setBoard([])) }, [])
  useEffect(() => { load() }, [load])
  useRealtime(load)

  const [cnpjCopiado, setCnpjCopiado] = useState<string | null>(null)
  function copiarCnpj(cnpj: string, id: string) {
    navigator.clipboard.writeText(cnpj.replace(/\D/g, '')).then(() => {
      setCnpjCopiado(id)
      setTimeout(() => setCnpjCopiado(c => (c === id ? null : c)), 1500)
    }).catch(() => {})
  }
  // Cartão CNPJ da Receita não aceita CNPJ via URL (tem captcha), então ao abrir
  // também copiamos o CNPJ para colar no formulário.
  function abrirCartaoCnpj(cnpj: string) {
    navigator.clipboard.writeText(cnpj.replace(/\D/g, '')).catch(() => {})
    window.open('https://solucoes.receita.fazenda.gov.br/servicos/cnpjreva/cnpjreva_solicitacao.asp', '_blank', 'noopener')
  }

  async function toggle(c: OnboardingCliente, itemKey: string, done: boolean) {
    setBusy(itemKey + c.id)
    setBoard(b => b?.map(x => x.id === c.id
      ? { ...x, checks: done ? [...x.checks, itemKey] : x.checks.filter(k => k !== itemKey) }
      : x) ?? b)
    try { await setOnboardingCheck(c.id, itemKey, done) }
    catch { alert('Não foi possível atualizar. Recarregando.'); load() }
    finally { setBusy(null) }
  }

  async function toggleSetor(c: OnboardingCliente, setor: SetorId, done: boolean) {
    const key = doneKey(setor)
    setBusy(key + c.id)
    setBoard(b => b?.map(x => x.id === c.id
      ? { ...x, checks: done ? [...x.checks, key] : x.checks.filter(k => k !== key) }
      : x) ?? b)
    try { await setOnboardingCheck(c.id, key, done) }
    catch (e) { alert(e instanceof Error ? e.message : 'Erro ao concluir setor.'); load() }
    finally { setBusy(null) }
  }

  async function confirmarConclusao(valor: number | null, vencimento: string) {
    if (!concluindo) return
    try { await concluirOnboarding(concluindo.id, valor, vencimento); setConcluindo(null); load() }
    catch (e) { alert(e instanceof Error ? e.message : 'Erro ao concluir.') }
  }

  const [abrindo, setAbrindo] = useState<string | null>(null)
  const [paraSocietario, setParaSocietario] = useState<OnboardingCliente | null>(null)
  // 23/11/2026 (usuário): Nauta — botão "Avisar Guilherme": abre os dados do novo cliente (editáveis) e, no ok, manda ao Guilherme
  const [avisoGui, setAvisoGui] = useState<OnboardingCliente | null>(null)
  // 27/11/2026 (usuário): botão "Atualizar tudo" — Obrigô, CRM da Elliza e pastas do Drive (normalmente é automático; aqui é manual)
  const [atualizando, setAtualizando] = useState<string | null>(null)
  async function atualizarTudo(c: OnboardingCliente) {
    if (!window.confirm(`Atualizar tudo de ${c.emp_nome || c.nome}?

O Obrigô, o CRM e as pastas do Drive serão acertados com os dados do cadastro.`)) return
    setAtualizando(c.id)
    try {
      const r = await fetch('/api/onboarding/atualizar-tudo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: c.id }) })
      const j = await r.json().catch(() => ({}))
      alert(r.ok ? `Atualizado. ✅

${j.msg || ''}` : (j.error || 'Não consegui atualizar.'))
    } catch { alert('Não consegui atualizar.') } finally { setAtualizando(null) }
  }
  async function abrirCadastro(c: OnboardingCliente) {
    setAbrindo(c.id)
    try {
      const r = await abrirFichaObrigo(c.id)
      router.push(r.path)
    } catch {
      alert('Não foi possível abrir o cadastro no Obrigô.')
    } finally {
      setAbrindo(null)
    }
  }

  // 16/11/2026 (usuário): Nauta — "Enviar para MEI" tira do onboarding e cria o MEI no cadastro de MEI (Obrigô)
  const [enviandoMei, setEnviandoMei] = useState<string | null>(null)
  async function enviarParaMei(c: OnboardingCliente) {
    if (!window.confirm(`Enviar ${c.emp_nome || c.nome} para o cadastro de MEI?\n\nO cliente sai do onboarding e passa a aparecer no módulo MEI.`)) return
    setEnviandoMei(c.id)
    try {
      const r = await fetch('/api/onboarding/enviar-mei', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: c.id }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) alert(j.error || j.mei || 'Não consegui enviar para o MEI.')
      load()
    } finally { setEnviandoMei(null) }
  }

  async function enviarLink(c: OnboardingCliente) {
    if (!c.cliente_id) { alert('Cadastro do cliente não encontrado.'); return }
    try {
      const r = await gerarLinkCadastro(c.cliente_id)
      await navigator.clipboard?.writeText(r.url).catch(() => {})
      alert('Link de cadastro copiado:\n\n' + r.url)
    } catch { alert('Erro ao gerar o link.') }
  }

  // 30/11/2026 (usuário): "preciso que tenha um símbolo de gerar link para o cadastro (completar)" — ícone no quadro; usa o link do
  // lead (/cadastro/<token>), que REAPROVEITA o link ainda válido (não invalida o que já foi mandado ao cliente) e cria a ficha se faltar.
  const [gerandoLink, setGerandoLink] = useState<string | null>(null)
  async function linkCompletar(c: OnboardingCliente) {
    setGerandoLink(c.id)
    try {
      const r = await gerarLinkCadastroLead(c.id)
      if (!r?.url) throw new Error('sem link')
      await navigator.clipboard?.writeText(r.url).catch(() => {})
      alert(`Link para ${c.emp_nome || c.nome} completar o cadastro (já copiado):\n\n${r.url}`)
    } catch { alert('Erro ao gerar o link do cadastro.') } finally { setGerandoLink(null) }
  }

  function MiniBtn({ title, onClick, color = '#9ca3af', children }: { title: string; onClick: () => void; color?: string; children: React.ReactNode }) {
    return (
      <button title={title} onClick={onClick}
        className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:bg-white/10" style={{ color }}>
        {children}
      </button>
    )
  }

  const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const termo = semAcento(busca.trim())
  // 16/11/2026 (usuário): achar por QUALQUER parte do nome ("joelma" acha "25.568.685 JOELMA ..."), palavras em qualquer
  // ordem, sem acento/maiúscula; números acham pelo CNPJ com ou sem pontuação.
  const palavras = termo.split(/\s+/).filter(Boolean)
  const digBusca = termo.replace(/\D/g, '')
  const boardFiltrado = (board ?? []).filter(c => {
    if (!termo) return true
    const tudo = semAcento(`${c.emp_nome ?? ''} ${c.nome ?? ''} ${c.emp_cnpj ?? ''}`)
    if (palavras.every(p => tudo.includes(p))) return true
    return digBusca.length >= 3 && (c.emp_cnpj ?? '').replace(/\D/g, '').includes(digBusca)
  })
  const ordenados = ordem === 'recentes' ? boardFiltrado
    : ordem === 'antigos' ? [...boardFiltrado].reverse()
    : [...boardFiltrado].sort((a, b) => (progresso(b) - progresso(a)) * (ordem === 'mais' ? 1 : -1))
  // Sem CNPJ não conclui: a empresa continua em onboarding
  const temCnpj = (c: OnboardingCliente) => (c.emp_cnpj ?? '').replace(/\D/g, '').length === 14
  const BTN_VISTA ='flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold'
  const BTN_ON = `${BTN_VISTA} bg-[color:var(--sys-accent)] text-white`
  const BTN_OFF = `${BTN_VISTA} border border-slate-300 bg-white text-slate-500 hover:bg-slate-100`

  return (
    <div className="p-6 lg:p-8">
      {linkAvulso && <LinkAvulsoModal onClose={() => setLinkAvulso(false)} />}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-white mb-1 flex items-center gap-2" style={{ letterSpacing: '-0.02em' }}>
            <Rocket size={22} className="text-[color:var(--sys-accent)]" /> {ehNauta ? 'Empresas — Onboarding' : 'Onboarding'}
          </h1>
          <p className="text-gray-500 text-sm mb-6">Clientes em processo. Marque os itens do seu setor conforme conclui.</p>
        </div>
        {/* Busca + ordenação + alternador Kanban / Lista */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="relative mr-1.5">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nome ou CNPJ…"
              className="w-56 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-[13px] text-slate-700 outline-none focus:border-[#F47920]" />
          </div>
          <select value={ordem} onChange={e => setOrdem(e.target.value)} title="Ordenar os cards"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-slate-600 outline-none mr-1.5">
            <option value="recentes">Chegada: mais recentes primeiro</option>
            <option value="antigos">Chegada: mais antigos primeiro</option>
            <option value="mais">Mais processos finalizados</option>
            <option value="menos">Menos processos finalizados</option>
          </select>
          <button onClick={() => setLinkAvulso(true)} title="Link para o cliente preencher o cadastro — ao enviar, o quadro aparece aqui (sem passar pelo comercial)"
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-bold text-white mr-1.5" style={{ background: '#F47920' }}>
            <Link2 size={15} /> Link de cadastro avulso
          </button>
          <button onClick={() => setVista('kanban')} className={vista === 'kanban' ? BTN_ON : BTN_OFF} title="Ver em Kanban">
            <LayoutGrid size={15} /> Kanban
          </button>
          <button onClick={() => (ehNauta ? router.push('/sistema/obrigo/empresas') : setVista('lista'))} className={vista === 'lista' ? BTN_ON : BTN_OFF} title="Ver em lista">
            <ListIcon size={15} /> Lista
          </button>
        </div>
      </div>

      {board === null ? (
        <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[color:var(--sys-accent)]" /></div>
      ) : board.length === 0 ? (
        <div className="rounded-2xl p-10 text-center" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
          <p className="text-gray-400 text-sm">Nenhum cliente em onboarding no momento.</p>
        </div>
      ) : vista === 'lista' ? (
        <div className="overflow-x-auto rounded-2xl" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500" style={{ borderBottom: '1px solid var(--sys-border)' }}>
                <th className="px-4 py-3">Empresa</th>
                <th className="px-4 py-3">CNPJ</th>
                <th className="px-4 py-3">Categoria</th>
                <th className="px-4 py-3">Andamento</th>
                <th className="px-4 py-3">Setores pendentes</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {ordenados.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-500">Nenhum cliente encontrado para "{busca}".</td></tr>
              )}
              {ordenados.map(c => {
                const cat = c.onboarding_categoria ?? ''
                const checks = checksEfetivos(c.checks, c.cadastro_completo)
                const todos = SETORES.flatMap(s => itensDoSetor(s.id, cat))
                const feitos = todos.filter(i => checks.includes(i.key)).length
                const pct = todos.length ? Math.round((feitos / todos.length) * 100) : 0
                const pendentes = SETORES.filter(s => itensDoSetor(s.id, cat).length > 0 && !setorConcluido(s.id as SetorId, checks))
                const prontoConcluir = tudoConcluido(cat, checks)
                return (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--sys-surface-4)' }}>
                    <td className="px-4 py-2.5">
                      {/* 12/11/2026 (usuário): nome da empresa na lista abre o cadastro (mesmo do botão "Cadastro (Obrigô)") */}
                      <button type="button" onClick={() => abrirCadastro(c)} title="Abrir o cadastro"
                        className="text-left text-white font-semibold leading-tight hover:text-[color:var(--sys-accent)] hover:underline inline-flex items-center gap-1.5">
                        {c.emp_nome || c.nome}
                        {abrindo === c.id && <Loader2 size={12} className="animate-spin" />}
                      </button>
                      {c.emp_nome && <p className="text-[11px] text-gray-500 leading-tight">{c.nome}</p>}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-gray-400 whitespace-nowrap">{c.emp_cnpj || '—'}</td>
                    <td className="px-4 py-2.5 text-xs text-[color:var(--sys-accent)]">{catLabel(c.onboarding_categoria)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-24 rounded-full" style={{ background: 'var(--sys-surface-4)' }}>
                          <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: prontoConcluir ? '#22c55e' : '#F47920' }} />
                        </div>
                        <span className="text-[11px] text-gray-400 whitespace-nowrap">{feitos}/{todos.length}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-gray-400">
                      {prontoConcluir ? <span className="text-[#22c55e] font-semibold">Todos concluídos</span> : pendentes.map(s => s.label).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-0.5">
                        {ehGestor && prontoConcluir && !temCnpj(c) && (
                          <span className="mr-1 text-[11px] font-semibold text-amber-400" title="Informe o CNPJ no cadastro para poder concluir">Falta CNPJ</span>
                        )}
                        {ehGestor && prontoConcluir && temCnpj(c) && (
                          <button onClick={() => setConcluindo(c)} title="Concluir onboarding"
                            className="mr-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white"
                            style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
                            <CheckCircle2 size={12} /> Concluir
                          </button>
                        )}
                        <a title="Abrir a conversa no painel da Elliza (Ctrl+clique: WhatsApp Web)" href={painelLink(c.whatsapp)} onClick={e => abrirWhats(e, c.whatsapp)} target="_blank" rel="noopener noreferrer"
                          className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:bg-green-500/15" style={{ color: '#25D366' }}>
                          <MessageCircle size={15} />
                        </a>
                        <MiniBtn title="Editar lead" onClick={() => setEditId(c.id)}><Pencil size={14} /></MiniBtn>
                        <MiniBtn title="Anotações do cliente" onClick={() => setAnotacoesLead({ id: c.id, nome: c.emp_nome || c.nome })} color="var(--sys-accent)"><Clock size={14} /></MiniBtn>
                        <MiniBtn title="Enviar para o Societário (novo formulário no Kanban)" onClick={() => setParaSocietario(c)} color="#f59e0b"><Briefcase size={14} /></MiniBtn>
                        {ehNauta && <MiniBtn title="Avisar Erviton (novo cliente)" onClick={() => setAvisoGui(c)} color="#38bdf8"><BellRing size={14} /></MiniBtn>}
                        <MiniBtn title="Atualizar tudo (Obrigô, CRM e pastas)" onClick={() => atualizarTudo(c)} color="#a78bfa">{atualizando === c.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</MiniBtn>
                      <MiniBtn title="Gerar link para o cliente completar o cadastro (copia o link)" onClick={() => linkCompletar(c)} color="#a99bff">
                          {gerandoLink === c.id ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                        </MiniBtn>
                      <MiniBtn title="Cadastro (Obrigô)" onClick={() => abrirCadastro(c)} color="#22c55e">
                          {abrindo === c.id ? <Loader2 size={15} className="animate-spin" /> : <ClipboardCheck size={15} />}
                        </MiniBtn>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <>
        {setas?.rola &&([['esq', -1, setas.esq, { left: setas.l }], ['dir', 1, setas.dir, { right: setas.r }]] as const).map(([lado, sentido, ativo, pos]) => (
          <button key={lado} onClick={() => moverCard(sentido)} disabled={!ativo} title={sentido < 0 ? 'Card anterior' : 'Próximo card'}
            className="w-11 h-11 rounded-full shadow-lg flex items-center justify-center transition-opacity disabled:opacity-25 disabled:cursor-default"
            style={{ position: 'fixed', top: '50%', transform: 'translateY(-50%)', zIndex: 30, background: '#F47920', color: '#fff', ...pos }}>
            {sentido < 0 ? <ChevronLeft size={22} /> : <ChevronRight size={22} />}
          </button>
        ))}
        <div ref={boardRef} onScroll={atualizarSetas} className="flex gap-5 overflow-x-auto pb-4">
          {boardFiltrado.length === 0 && (
            <p className="w-full py-10 text-center text-sm text-gray-500">Nenhum cliente encontrado para "{busca}".</p>
          )}
          {ordenados.map(c => {
            const cat = c.onboarding_categoria ?? ''
            const checks = checksEfetivos(c.checks, c.cadastro_completo)
            // 16/11/2026 (usuário): na Nauta, card de "Abrir MEI" = só a parte do Gerente e um único botão "Enviar para MEI"
            const meiNauta = ehNauta && cat === 'abrir-mei'
            // Setores que pertencem ao usuário (gerente/admin = todos)
            const setoresDoUsuario = meiNauta ? SETORES.filter(s => s.id === 'gerente') : ehGestor ? SETORES : SETORES.filter(s => s.id === role)
            const itens = setoresDoUsuario.flatMap(s => itensDoSetor(s.id, cat))
            const feitos = itens.filter(i => checks.includes(i.key)).length
            // Gerente: por padrão mostra só a seção dele; expande para ver todos
            const expandido = expandidos.has(c.id)
            const setoresVisiveis = meiNauta || (ehGestor && !expandido) ? SETORES.filter(s => s.id === 'gerente') : setoresDoUsuario
            const prontoConcluir = tudoConcluido(cat, checks)
            return (
              <div key={c.id} className="w-80 shrink-0 rounded-2xl p-4 transition-all"
                style={{
                  background: prontoConcluir ? 'rgba(34,197,94,0.06)' : 'var(--sys-surface)',
                  border: prontoConcluir ? '1.5px solid #22c55e' : '1px solid var(--sys-border)',
                  boxShadow: prontoConcluir ? '0 0 14px rgba(34,197,94,0.25)' : undefined,
                }}>
                {/* Cabeçalho do cliente */}
                <div className="mb-3 pb-3 border-b" style={{ borderColor: 'var(--sys-surface-4)' }}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-white font-bold leading-tight truncate">{c.emp_nome || c.nome}</p>
                      {c.emp_nome && <p className="text-[11px] text-gray-500 leading-tight truncate mt-0.5">{c.nome}</p>}
                    </div>
                    <span className="text-[11px] text-gray-500 font-bold shrink-0 mt-0.5">{feitos}/{itens.length}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1.5">
                    <span className="text-[color:var(--sys-accent)] text-xs truncate">{catLabel(c.onboarding_categoria)}</span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <MiniBtn title={verTodos.has(c.id) ? 'Ocultar itens concluídos' : 'Mostrar todos os itens (concluídos e pendentes)'}
                        onClick={() => toggleVerTodos(c.id)} color={verTodos.has(c.id) ? 'var(--sys-accent)' : '#9ca3af'}>
                        {verTodos.has(c.id) ? <EyeOff size={14} /> : <Eye size={14} />}
                      </MiniBtn>
                      <a title="Abrir a conversa no painel da Elliza (Ctrl+clique: WhatsApp Web)" href={painelLink(c.whatsapp)} onClick={e => abrirWhats(e, c.whatsapp)} target="_blank" rel="noopener noreferrer"
                        className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:bg-green-500/15" style={{ color: '#25D366' }}>
                        <MessageCircle size={15} />
                      </a>
                      <MiniBtn title="Editar lead" onClick={() => setEditId(c.id)}><Pencil size={14} /></MiniBtn>
                      <MiniBtn title="Anotações do cliente" onClick={() => setAnotacoesLead({ id: c.id, nome: c.emp_nome || c.nome })} color="var(--sys-accent)"><Clock size={14} /></MiniBtn>
                      {!meiNauta && <MiniBtn title="Enviar para o Societário (novo formulário no Kanban)" onClick={() => setParaSocietario(c)} color="#f59e0b"><Briefcase size={14} /></MiniBtn>}
                      {ehNauta && <MiniBtn title="Avisar Erviton (novo cliente)" onClick={() => setAvisoGui(c)} color="#38bdf8"><BellRing size={14} /></MiniBtn>}
                        <MiniBtn title="Atualizar tudo (Obrigô, CRM e pastas)" onClick={() => atualizarTudo(c)} color="#a78bfa">{atualizando === c.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</MiniBtn>
                      <MiniBtn title="Gerar link para o cliente completar o cadastro (copia o link)" onClick={() => linkCompletar(c)} color="#a99bff">
                        {gerandoLink === c.id ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                      </MiniBtn>
                      <MiniBtn title="Cadastro (Obrigô)" onClick={() => abrirCadastro(c)} color="#22c55e">
                        {abrindo === c.id ? <Loader2 size={15} className="animate-spin" /> : <ClipboardCheck size={15} />}
                      </MiniBtn>
                    </div>
                  </div>
                  {c.emp_cnpj && (
                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      <span className="min-w-0 flex items-baseline gap-1.5 truncate">
                        <span className="text-gray-400 text-xs font-mono tracking-tight">{c.emp_cnpj}</span>
                        {c.emp_data_abertura && (
                          <span className="text-[11px] text-gray-500 whitespace-nowrap" title="Data de abertura do CNPJ (Receita Federal)">
                            · {c.emp_data_abertura.split('-').reverse().join('/')}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <MiniBtn title={cnpjCopiado === c.id ? 'Copiado!' : 'Copiar CNPJ'} onClick={() => copiarCnpj(c.emp_cnpj!, c.id)} color={cnpjCopiado === c.id ? '#22c55e' : '#9ca3af'}>
                          {cnpjCopiado === c.id ? <Check size={13} /> : <Copy size={13} />}
                        </MiniBtn>
                        <MiniBtn title="Abrir Cartão CNPJ na Receita (copia o CNPJ p/ colar)" onClick={() => abrirCartaoCnpj(c.emp_cnpj!)} color="var(--sys-accent)"><ExternalLink size={13} /></MiniBtn>
                      </div>
                    </div>
                  )}
                </div>

                {/* Concluir onboarding — só quando todos os setores concluíram */}
                {!meiNauta && ehGestor && prontoConcluir && !temCnpj(c) && (
                  <p className="w-full mb-4 rounded-lg px-3 py-2 text-center text-xs font-semibold text-amber-300"
                    style={{ background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)' }}>
                    Falta o CNPJ — informe no cadastro para concluir o onboarding
                  </p>
                )}
                {!meiNauta && ehGestor && prontoConcluir && temCnpj(c) && (
                  <button onClick={() => setConcluindo(c)}
                    className="w-full mb-4 inline-flex items-center justify-center gap-1.5 h-10 rounded-lg text-sm font-bold text-white"
                    style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)', boxShadow: '0 0 12px rgba(34,197,94,0.4)' }}>
                    <CheckCircle2 size={16} /> Concluir onboarding
                  </button>
                )}

                {/* Seções por setor */}
                <div className="space-y-4">
                  {setoresVisiveis.map(s => {
                    const setor = s.id as SetorId
                    const setorItens = itensDoSetor(setor, cat)
                    // Todos os setores liberados desde o início (sem esperar o gerente).
                    const editavel = podeEditarSetor(role, setor)
                    const concluido = setorConcluido(setor, checks)
                    const podeConcluir = editavel && setorItensCompletos(setor, cat, checks)
                    const mostrarTodos = verTodos.has(c.id)
                    const itensVisiveis = mostrarTodos ? setorItens : setorItens.filter(it => !checks.includes(it.key))
                    const ocultos = setorItens.length - itensVisiveis.length
                    return (
                      <div key={setor}>
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{s.label}</span>
                          {concluido && <CheckCircle2 size={12} className="text-[#22c55e]" />}
                        </div>

                        {setorItens.length === 0 ? (
                          <p className="text-[11px] text-gray-600 italic pl-0.5">Itens a definir.</p>
                        ) : (
                          <div className="space-y-1">
                            {itensVisiveis.map(it => {
                              const done = checks.includes(it.key)
                              const auto = it.key === ITEM_CADASTRO
                              const loading = busy === it.key + c.id
                              // cadastro: marca sozinho quando completo; à mão também (só não desmarca o automático)
                              const podeClicar = editavel && !(auto && c.cadastro_completo)
                              return (
                                <button key={it.key} disabled={!podeClicar || loading}
                                  onClick={() => toggle(c, it.key, !done)}
                                  title={auto ? (c.cadastro_completo ? 'Marcado automaticamente: o cadastro está completo' : 'Marca sozinho quando o cadastro fica completo — ou clique para marcar à mão') : undefined}
                                  className="w-full flex items-center gap-2 text-left text-sm rounded-lg px-2 py-1.5 transition-colors disabled:cursor-default"
                                  style={{ background: done ? 'rgba(34,197,94,0.10)' : 'transparent' }}>
                                  <span className="w-4 h-4 rounded flex items-center justify-center shrink-0"
                                    style={{ background: done ? '#22c55e' : 'transparent', border: done ? 'none' : '1.5px solid var(--sys-border-2)' }}>
                                    {loading ? <Loader2 size={11} className="animate-spin text-gray-400" /> : done ? <Check size={12} className="text-white" /> : null}
                                  </span>
                                  <span className={done ? 'text-gray-500 line-through' : 'text-gray-200'}>{it.label}</span>
                                  {auto && <span className="ml-auto text-[9px] uppercase font-bold text-gray-600 shrink-0">auto</span>}
                                </button>
                              )
                            })}
                            {ocultos > 0 && (
                              <button onClick={() => toggleVerTodos(c.id)} title="Mostrar os itens concluídos"
                                className="w-full text-center text-[11px] text-gray-500 hover:text-[color:var(--sys-accent)] py-0.5">
                                {itensVisiveis.length === 0 ? `✓ Todos os ${ocultos} itens concluídos` : `+${ocultos} concluído${ocultos > 1 ? 's' : ''} oculto${ocultos > 1 ? 's' : ''}`}
                              </button>
                            )}
                          </div>
                        )}

                        {/* MEI na Nauta: um único botão — tira do onboarding e manda para o cadastro de MEI */}
                        {/* 16/11/2026 (usuário): só libera depois que o CNPJ estiver no cadastro */}
                        {meiNauta && ehGestor && !temCnpj(c) && (
                          <p className="w-full mt-2.5 rounded-lg px-3 py-2 text-center text-xs font-semibold text-amber-300"
                            style={{ background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)' }}>
                            Falta o CNPJ — informe no cadastro para enviar ao MEI
                          </p>
                        )}
                        {meiNauta && ehGestor && (
                          <button onClick={() => enviarParaMei(c)} disabled={enviandoMei === c.id || !temCnpj(c)}
                            title={temCnpj(c) ? undefined : 'Informe o CNPJ no cadastro primeiro'}
                            className="w-full mt-2.5 inline-flex items-center justify-center gap-1.5 h-10 rounded-lg text-sm font-bold text-white disabled:opacity-60"
                            style={{ background: '#F47920', boxShadow: '0 0 10px rgba(244,121,32,0.35)' }}>
                            {enviandoMei === c.id ? <Loader2 size={15} className="animate-spin" /> : <Rocket size={15} />} Enviar para MEI
                          </button>
                        )}
                        {/* Ações do setor */}
                        {!meiNauta && setorItens.length > 0 && (editavel || (setor === 'gerente' && ehGestor)) && (
                          <div className="flex items-center justify-center flex-wrap gap-2 mt-2.5">
                            {setor === 'gerente' && ehGestor && (
                              <button onClick={() => enviarLink(c)}
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg"
                                style={{ background: 'rgba(124,111,255,0.12)', border: '1px solid rgba(124,111,255,0.3)', color: '#a99bff' }}>
                                <Link2 size={12} /> Enviar link de cadastro
                              </button>
                            )}
                            {editavel && (
                              concluido ? (
                                <button onClick={() => toggleSetor(c, setor, false)}
                                  className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg text-white"
                                  style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
                                  <CheckCircle2 size={12} /> Concluído
                                </button>
                              ) : (
                                <button onClick={() => toggleSetor(c, setor, true)} disabled={!podeConcluir}
                                  className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg disabled:opacity-40"
                                  style={{ background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.35)', color: '#22c55e' }}>
                                  <Check size={12} /> Concluir
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                {ehGestor && !meiNauta && (
                  <button onClick={() => toggleExpandir(c.id)}
                    className="w-full mt-3 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-bold transition-colors"
                    style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)', color: '#9ca3af' }}>
                    {expandido ? <>Recolher setores <ChevronUp size={14} /></> : <>Ver todos os setores <ChevronDown size={14} /></>}
                  </button>
                )}
              </div>
            )
          })}
        </div>
        </>
      )}

      {editId && <LeadModal leadId={editId} mode="edit" onClose={() => setEditId(null)} onChanged={load} />}
      {anotacoesLead && <AnotacoesModal leadId={anotacoesLead.id} nome={anotacoesLead.nome} onClose={() => setAnotacoesLead(null)} />}
      {paraSocietario && <SocietarioModal cliente={paraSocietario} onClose={() => setParaSocietario(null)} />}
      {avisoGui && <AvisoGuilhermeModal cliente={avisoGui} onClose={() => setAvisoGui(null)} />}
      {concluindo && <ConcluirModal cliente={concluindo} onClose={() => setConcluindo(null)} onConfirm={confirmarConclusao} />}
    </div>
  )
}

function ConcluirModal({ cliente, onClose, onConfirm }: {
  cliente: OnboardingCliente
  onClose: () => void
  onConfirm: (valor: number | null, vencimento: string) => Promise<void>
}) {
  const [valor, setValor] = useState(cliente.valor_honorario != null ? String(cliente.valor_honorario) : '')
  const [venc, setVenc] = useState(cliente.honorario_vencimento ?? '') // vem do comercial; vazio só se não cadastrado
  const [saving, setSaving] = useState(false)

  const FS = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }
  const FIELD = 'w-full h-10 px-3.5 rounded-lg text-sm text-white placeholder-gray-600 outline-none'

  async function salvar() {
    if (!venc) { alert('Informe a data do primeiro honorário.'); return }
    setSaving(true)
    try { await onConfirm(valor ? Number(valor) : null, venc) }
    finally { setSaving(false) }
  }

  const Info = ({ label, valor }: { label: string; valor: string }) => (
    <div className="flex justify-between gap-3 py-1.5 border-b" style={{ borderColor: 'var(--sys-surface-4)' }}>
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-sm text-gray-200 text-right truncate">{valor || '—'}</span>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl p-6" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-black text-white flex items-center gap-2"><CheckCircle2 size={18} className="text-[#22c55e]" /> Concluir onboarding</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={20} /></button>
        </div>

        <p className="text-xs text-gray-500 mb-3">Confira os dados antes de enviar o cliente para o Financeiro.</p>

        <div className="rounded-xl p-3 mb-4" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
          <Info label="Cliente" valor={cliente.nome} />
          <Info label="E-mail" valor={cliente.email} />
          <Info label="WhatsApp" valor={cliente.whatsapp} />
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Valor do honorário mensal (R$)</label>
            <input type="number" step="0.01" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={FIELD} style={FS} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Data do primeiro honorário</label>
            <input type="date" value={venc} onChange={e => setVenc(e.target.value)} className={FIELD} style={{ ...FS, colorScheme: 'dark' }} />
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-6">
          <button onClick={onClose} className="px-4 h-10 rounded-lg text-sm text-gray-300" style={FS}>Cancelar</button>
          <button onClick={salvar} disabled={saving}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-lg text-sm font-bold text-white disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <><CheckCircle2 size={15} /> Concluir e enviar ao Financeiro</>}
          </button>
        </div>
      </div>
    </div>
  )
}

// 23/11/2026 (usuário): Nauta — "Avisar Erviton" (era Guilherme): dados do novo cliente já preenchidos (editáveis); no ok vai tudo para o
// WhatsApp do Erviton 6438 (rota /api/onboarding/aviso-guilherme → ponte do escritório, destino fixo).
type AvisoCampos = { empresa: string; empresario: string; cnpj: string; telefone: string; email: string; honorario: string; vencimento: string }
function AvisoGuilhermeModal({ cliente, onClose }: { cliente: OnboardingCliente; onClose: () => void }) {
  const [f, setF] = useState<AvisoCampos | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const FS = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }

  useEffect(() => {
    fetch(`/api/onboarding/aviso-guilherme?leadId=${encodeURIComponent(cliente.id)}`)
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Erro ao carregar os dados'); return j })
      .then(j => setF(j as AvisoCampos))
      .catch(e => setErro(e instanceof Error ? e.message : 'Erro ao carregar os dados'))
  }, [cliente.id])

  async function enviar() {
    if (!f) return
    if (!window.confirm('Enviar estas informações para o Erviton pelo WhatsApp?')) return
    setSaving(true)
    try {
      const r = await fetch('/api/onboarding/aviso-guilherme', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: cliente.id, ...f }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Não consegui enviar.')
      alert('Enviado para o Erviton. ✅')
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Não consegui enviar.')
    } finally { setSaving(false) }
  }

  const campo = (k: keyof AvisoCampos, label: string, ph = '') => (
    <div>
      <label className="block text-xs font-semibold text-gray-400 mb-1">{label}</label>
      <input value={f?.[k] ?? ''} onChange={e => setF(p => (p ? { ...p, [k]: e.target.value } : p))} placeholder={ph}
        className="w-full px-3 h-9 rounded-lg text-sm text-white placeholder-gray-600 outline-none" style={FS} />
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-lg rounded-2xl p-6 max-h-[92vh] overflow-y-auto" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-black text-white flex items-center gap-2"><BellRing size={18} className="text-[#38bdf8]" /> Avisar Erviton — novo cliente</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={20} /></button>
        </div>
        <p className="text-xs text-gray-500 mb-4">Confira e ajuste as informações. No ok, tudo vai para o WhatsApp do Erviton.</p>
        {erro && <p className="text-sm text-red-400 mb-3">{erro}</p>}
        {!f && !erro && <div className="flex justify-center py-8"><Loader2 className="animate-spin text-gray-400" /></div>}
        {f && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">{campo('empresa', 'Empresa')}</div>
            <div className="sm:col-span-2">{campo('empresario', 'Empresário')}</div>
            {campo('cnpj', 'CNPJ', '00.000.000/0000-00')}
            {campo('telefone', 'Telefone', '(48) 99999-9999')}
            <div className="sm:col-span-2">{campo('email', 'E-mail')}</div>
            {campo('honorario', 'Honorário', 'R$ 0,00')}
            {campo('vencimento', 'Vencimento', 'dd/mm/aaaa')}
          </div>
        )}
        <div className="flex justify-end gap-2 mt-6">
          <button onClick={onClose} className="px-4 h-10 rounded-lg text-sm text-gray-300" style={FS}>Cancelar</button>
          <button onClick={enviar} disabled={saving || !f}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-lg text-sm font-bold text-white disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg, #38bdf8, #0284c7)' }}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <><Send size={15} /> Ok, enviar</>}
          </button>
        </div>
      </div>
    </div>
  )
}

// 13/11/2026: Onboarding → Societário. Escolhe o tipo de processo; o card entra na coluna "Formulário" do Kanban do Societário.
function SocietarioModal({ cliente, onClose }: { cliente: OnboardingCliente; onClose: () => void }) {
  const [servico, setServico] = useState('')
  const [obs, setObs] = useState('')
  const [saving, setSaving] = useState(false)
  const FS = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }

  async function enviar() {
    if (!servico) { alert('Escolha o tipo de processo.'); return }
    setSaving(true)
    try {
      const r = await enviarParaSocietario(cliente.id, servico, obs)
      alert(r.jaExistia
        ? `Já existe um processo de ${servico} aberto para este cliente no Societário${r.codigo ? ` (${r.codigo})` : ''}.`
        : `Enviado para o Societário${r.codigo ? ` — processo ${r.codigo}` : ''}, na coluna Formulário.`)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Não foi possível enviar para o Societário.')
    } finally { setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl p-6" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-black text-white flex items-center gap-2"><Briefcase size={18} className="text-[#f59e0b]" /> Enviar para o Societário</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={20} /></button>
        </div>
        <p className="text-sm text-gray-300 mb-1 truncate">{cliente.emp_nome || cliente.nome}</p>
        <p className="text-xs text-gray-500 mb-4">Vai aparecer no Kanban do Societário como novo formulário (coluna Formulário).</p>
        <label className="block text-xs font-semibold text-gray-400 mb-1">Tipo de processo</label>
        <div className="grid grid-cols-3 gap-2 mb-4">
          {['Abertura', 'Alteração', 'Baixa'].map(s => (
            <button key={s} onClick={() => setServico(s)} className="h-10 rounded-lg text-sm font-semibold"
              style={servico === s ? { background: '#f59e0b', color: '#111' } : { ...FS, color: '#d1d5db' }}>{s}</button>
          ))}
        </div>
        <label className="block text-xs font-semibold text-gray-400 mb-1">Observação (opcional)</label>
        <textarea value={obs} onChange={e => setObs(e.target.value)} rows={3} placeholder="Ex.: incluir atividade, mudar endereço…"
          className="w-full px-3.5 py-2 rounded-lg text-sm text-white placeholder-gray-600 outline-none" style={FS} />
        <div className="flex justify-end gap-2 mt-6">
          <button onClick={onClose} className="px-4 h-10 rounded-lg text-sm text-gray-300" style={FS}>Cancelar</button>
          <button onClick={enviar} disabled={saving}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-lg text-sm font-bold text-black disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg, #fbbf24, #f59e0b)' }}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <><Briefcase size={15} /> Enviar</>}
          </button>
        </div>
      </div>
    </div>
  )
}
