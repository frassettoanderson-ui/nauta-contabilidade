'use client'

import { useEffect, useState, useCallback } from 'react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Loader2, Search, DollarSign, MessageCircle, X, Plus, Trash2, Phone, Mail, Smartphone, CalendarClock, ChevronUp, ChevronDown, ChevronsUpDown, ExternalLink, RefreshCw, Send, Copy, Zap, AlertTriangle, Check, Link2, CreditCard } from 'lucide-react'
import { referenciaDe } from '@/lib/referencia'
import { MODELOS_COBRANCA, preencherModelo } from '@/lib/cobranca-modelos'
import { listFinanceiro, listPagamentos, addPagamento, deletePagamento, listEventos, addEvento, asaasResumo, asaasSincronizar, asaasEnviarLink, cobrarComModelo, cobrarTodosComModelo, lembrarBoleto, lembrarTodosBoletos, enviosResumo, enviarCobrancaAgora, listEnviosCobranca, gerarPixAutomatico, getPixAutomatico, cancelarPixAutomatico, getCartaoRecorrente, setCartaoRecorrente, iniciarLoteCartao, getLoteCartao, type LoteCartaoRow, type CartaoRecorrenteRow, type PagamentoRow, type EventoRow, type AsaasResumo, type AsaasResumoItem, type EnviosResumo, type EnvioRow, type PixAutoRow, type TipoEnvioCobranca } from '@/lib/api'

type Row = Record<string, unknown>
const s = (v: unknown) => String(v ?? '')
const money = (v: unknown) => {
  const n = Number(v)
  return isNaN(n) || v == null || v === '' ? '—' : `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
}
const dataBR = (v: unknown) => { if (!v) return '—'; const str = s(v); const d = new Date(str.length === 10 ? str + 'T00:00:00' : str); return isNaN(d.getTime()) ? '—' : format(d, 'dd/MM/yyyy', { locale: ptBR }) }
const primeiroNome = (n: string) => n.trim().split(/\s+/)[0]
const waDigits = (t: string) => (t || '').replace(/\D/g, '')

const STATUS = {
  em_dia:    { label: 'Em dia',   bg: 'rgba(34,197,94,0.12)',  color: '#22c55e' },
  a_vencer:  { label: 'A vencer', bg: 'rgba(251,191,36,0.12)', color: '#fbbf24' },
  atrasado:  { label: 'Atrasado', bg: 'rgba(239,68,68,0.12)',  color: '#f87171' },
} as const
type StatusKey = keyof typeof STATUS

function StatusBadge({ status, meses }: { status: string; meses: number }) {
  const c = STATUS[(status as StatusKey)] ?? STATUS.em_dia
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full" style={{ background: c.bg, color: c.color }}>
      {c.label}
      {status === 'atrasado' && meses > 1 && (
        <span className="ml-0.5 inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px]" style={{ background: '#f87171', color: '#fff' }}>{meses}</span>
      )}
    </span>
  )
}

// Último lembrete: data/hora e, ao lado, como saiu no WhatsApp e no e-mail (verde = enviado, vermelho = falhou, cinza = não foi)
function LembreteCell({ l }: { l?: { quando: string; whats: boolean | null; email: boolean | null; retido?: string | null } }) {
  if (!l) return <span className="text-[11px] text-gray-600">Nunca enviado</span>
  const d = new Date(l.quando)
  // retido pela regra dos 7 dias (06/11/2026): mostra o motivo no lugar dos canais
  if (l.retido && l.whats == null && l.email == null) return (
    <span title={l.retido} className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 h-5 rounded-md" style={{ background: 'rgba(251,191,36,0.12)', color: '#fbbf24' }}>
      <AlertTriangle size={11} /> Retido {isNaN(d.getTime()) ? '' : format(d, 'dd/MM')} · {l.retido.match(/faltam \d+ dias/)?.[0] ?? 'fora do prazo'}
    </span>
  )
  const canal = (ok: boolean | null, Icon: typeof Mail, nome: string) => {
    const c = ok === true ? { bg: 'rgba(34,197,94,0.12)', color: '#22c55e', t: 'enviado' }
      : ok === false ? { bg: 'rgba(239,68,68,0.12)', color: '#f87171', t: 'falhou' }
      : { bg: 'rgba(100,116,139,0.12)', color: '#64748b', t: 'não enviado' }
    return (
      <span title={`${nome}: ${c.t}`} className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 h-5 rounded-md" style={{ background: c.bg, color: c.color }}>
        <Icon size={11} /> {ok === true ? <Check size={10} /> : ok === false ? <X size={10} /> : '—'}
      </span>
    )
  }
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] text-gray-400 mr-1">{isNaN(d.getTime()) ? '—' : format(d, 'dd/MM HH:mm')}</span>
      {canal(l.whats, MessageCircle, 'WhatsApp')}
      {canal(l.email, Mail, 'E-mail')}
    </div>
  )
}

function msgCobranca(nome: string, meses: number) {
  const ref = meses > 1 ? `${meses} meses de honorário` : 'o honorário do mês vigente'
  return `Olá ${primeiroNome(nome)}, tudo bem? 😊\n\nAqui é da *Nauta Contabilidade*. Identificamos que ${ref} está em aberto.\n\nVocê poderia, por gentileza, nos informar uma previsão para o pagamento? Se precisar de segunda via ou de qualquer ajuda, é só nos chamar.\n\nDesde já agradecemos! 🙏`
}

export default function FinanceiroPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busca, setBusca] = useState('')
  const [cobranca, setCobranca] = useState<Row | null>(null)
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'empresa', dir: 1 })

  const [asaas, setAsaas] = useState<AsaasResumo | null>(null)
  const [syncing, setSyncing] = useState<string | null>(null) // leadId em sincronização, ou 'todos'
  const [envios, setEnvios] = useState<EnviosResumo | null>(null)
  const [enviando, setEnviando] = useState<string | null>(null)
  const [pago, setPago] = useState<Row | null>(null)
  const [gerando, setGerando] = useState<string | null>(null)
  // Popup de cobrança: um cliente (row) ou todos ('todos')
  const [cobrar, setCobrar] = useState<Row | 'todos' | 'selecionados' | null>(null)
  // 28/11/2026 (usuário): flags para ticar as empresas e mandar um modelo só para as marcadas (ex.: Acompanhamento p/ uns, Cobrança firme p/ outros)
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [lote, setLote] = useState<LoteCartaoRow | null>(null)
  const [loteAberto, setLoteAberto] = useState(false)
  useEffect(() => { getLoteCartao().then(l => { if (l && !l.fim) { setLote(l); setLoteAberto(true) } }).catch(() => {}) }, [])
  useEffect(() => {
    if (!lote || lote.fim) return
    const t = setInterval(() => getLoteCartao().then(l => { if (l) setLote(l); if (l?.fim) load() }).catch(() => {}), 5000)
    return () => clearInterval(t)
  }, [lote])
  async function loteCartao(ativar: boolean) {
    const n = marcados.size
    const txt = ativar
      ? `Ativar o CARTÃO DE CRÉDITO RECORRENTE para ${n} empresa(s) marcada(s)?\n\nCada uma recebe por WhatsApp e e-mail o link para pagar a próxima mensalidade com o cartão (as seguintes são cobradas no cartão automaticamente). As mensagens saem uma a uma, com 1 a 1,5 min de intervalo. Quem já está no cartão não recebe de novo.`
      : `Voltar ${n} empresa(s) marcada(s) para boleto/PIX? (nenhuma mensagem é enviada)`
    if (!confirm(txt)) return
    try { const l = await iniciarLoteCartao([...marcados], ativar, true); setLote(l); setLoteAberto(true); setMarcados(new Set()) }
    catch (e) { alert('Cartão recorrente: ' + ((e as Error).message || 'erro')) }
  }
  const marcar = (id: string) => setMarcados(m => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n })
  // Abas: Atuan (em atraso, cobrança automática/manual) e Nauta Contabilidade (todos os clientes, só baixa manual)
  const [aba, setAba] = useState<'atuan' | 'avencer' | 'nauta'>('atuan')
  // Aba "Vencem em <mês>": lembrete com PIX e boleto do mês (1 por cliente por dia)
  const [lembrando, setLembrando] = useState<string | null>(null)
  async function lembrar(r: Row) {
    const lid = s(r.lead_id), b = boleto(r)
    const comVencido = s(r.status_global || r.financeiro_status) === 'atrasado'
    if (!confirm(`Enviar o lembrete do honorário para ${s(r.emp_nome) || s(r.lead_nome)}?\n\n${money(b?.valor ?? 0)} · vence ${dataBR(b?.vencimento)}\nVai por WhatsApp e e-mail, com a chave PIX e o boleto.${comVencido ? '\n\nEste cliente tem honorário VENCIDO: vai junto o aviso e os dois boletos (o vencido e o do mês).' : ''}`)) return
    setLembrando(lid)
    try {
      const res = await lembrarBoleto(lid, b?.id)
      const falha = res.envios.filter(e => !e.ok)
      const retido = res.envios.find(e => e.canal === 'retido')
      if (retido) alert(retido.erro || 'Lembrete retido: ainda faltam 7 dias ou mais para o vencimento.')
      else if (!res.envios.length) alert('Cliente sem WhatsApp e sem e-mail para o lembrete.')
      else if (falha.length) alert('Enviado com falha em algum canal:\n' + res.envios.map(e => `${e.ok ? '✓' : '✗'} ${e.canal}${e.erro ? ': ' + e.erro : ''}`).join('\n'))
      load()
    } catch (e) { alert('Lembrete: ' + ((e as Error).message || 'erro')) }
    finally { setLembrando(null) }
  }
  async function lembrarTodos(pendentes: number) {
    if (!confirm(`Enviar o lembrete do honorário (com PIX e boleto) para ${pendentes} cliente(s) que ainda não foram lembrados hoje?\n\nSó sai para quem tem vencimento em MENOS de 7 dias; os demais ficam retidos, com o motivo na coluna Lembrete.\n\nO envio é feito aos poucos (1 a cada 1–2 minutos) para proteger o WhatsApp.`)) return
    try {
      const r = await lembrarTodosBoletos()
      alert(r.iniciado ? `Lembrete iniciado para ${r.total} cliente(s). Os envios acontecem em segundo plano — acompanhe pelo contador no topo.` : 'Nenhum cliente pendente de lembrete hoje.')
      load()
    } catch (e) { alert('Lembrete: ' + ((e as Error).message || 'erro')) }
  }

  const load = useCallback(() => {
    listFinanceiro().then(setRows).catch(() => setRows([]))
    asaasResumo().then(setAsaas).catch(() => setAsaas(null))
    enviosResumo().then(setEnvios).catch(() => setEnvios(null))
  }, [])
  useEffect(() => { load() }, [load])

  // Envio manual pelo WhatsApp da Nauta (+ e-mail se configurado); registra em cobranca_envios
  async function enviar(leadId: string, tipo: TipoEnvioCobranca) {
    setEnviando(leadId)
    try {
      const r = await enviarCobrancaAgora(leadId, tipo)
      const falha = r.envios.filter(e => !e.ok)
      load()
      if (falha.length) alert('Falha no envio:\n' + falha.map(f => `• ${f.canal}: ${f.erro}`).join('\n'))
    } catch (e) { alert('Envio: ' + ((e as Error).message || 'erro')) }
    finally { setEnviando(null) }
  }
  // "Enviar link": atualiza (ou gera) o boleto do mês atrasado com multa + juros do dia (ou só o
  // honorário, se desmarcado na janela), vencendo em 3 dias, e já envia ao cliente por WhatsApp/e-mail.
  const [linkAtraso, setLinkAtraso] = useState<Row | null>(null)
  async function enviarLinkAtraso(r: Row, semEncargos: boolean) {
    const lid = s(r.lead_id)
    setLinkAtraso(null)
    setGerando(lid)
    try {
      const { link: c, envio } = await asaasEnviarLink(lid, semEncargos)
      load()
      const ref = referenciaDe(c.competencia)?.extenso ?? '—'
      const det = c.multa == null ? '(boleto já atualizado hoje)' : semEncargos ? 'Só o honorário — sem multa e juros' : `Honorário ${money(c.honorario)} + multa ${money(c.multa)} + juros ${money(c.juros)} (${c.dias} dias)`
      const falhas = envio.envios.filter(e => !e.ok)
      alert(`Link enviado — referente a ${ref}\n\n${money(c.valor)} · vence ${dataBR(c.vencimento)}\n${det}\n\n${envio.envios.map(e => `${e.ok ? '✓' : '✗'} ${e.canal}${e.erro ? ': ' + e.erro : ''}`).join('\n')}${falhas.length ? '\n\nAtenção: houve falha em algum canal.' : ''}`)
    } catch (e) { alert('Enviar link: ' + ((e as Error).message || 'erro')) }
    finally { setGerando(null) }
  }
  async function syncLead(leadId: string) {
    setSyncing(leadId)
    try { await asaasSincronizar(leadId); load() }
    catch (e) { alert('Asaas: ' + ((e as Error).message || 'erro ao sincronizar')) }
    finally { setSyncing(null) }
  }

  const base = rows ?? []

  // Cobrança = clientes com honorário em atraso (qualquer mês passado não pago — status_global),
  // exceto os da Nauta Contabilidade (cobrança manual, fora do fluxo automático).
  const atrasado = (r: Row) => s(r.status_global || r.financeiro_status) === 'atrasado'
  const ehNauta = (r: Row) => s(r.contabilidade) === 'nauta'
  const emAtraso = (r: Row) => (aba === 'nauta' ? ehNauta(r) : atrasado(r) && !ehNauta(r))
  const qtdAtuan = base.filter(r => atrasado(r) && !ehNauta(r)).length
  const qtdNauta = base.filter(ehNauta).length
  // Boletos do mês ainda a vencer (Asaas, pendentes) — aba "Vencem em <mês>"
  type Boleto = { id?: string; vencimento: string; valor: number; status: string; link: string | null }
  const boleto = (r: Row) => (r.boleto_mes ?? null) as Boleto | null
  // Boleto com vencimento já passado não entra
  const hojeISO = format(new Date(), 'yyyy-MM-dd')
  // 05/11/2026: quem tem honorário vencido também aparece aqui (o "Enviar link" leva o aviso e os dois boletos)
  const aVencer = (r: Row) => !ehNauta(r) && boleto(r)?.status === 'PENDING' && s(boleto(r)?.vencimento) >= hojeISO
  const filtradosAVencer = base.filter(aVencer)
    .filter(r => !busca.trim() || [r.emp_nome, r.responsavel, r.lead_nome].some(v => s(v).toLowerCase().includes(busca.toLowerCase())))
  const mesNome = format(new Date(), 'MMMM', { locale: ptBR })
  // "Em aberto" = honorário × meses em atraso (soma o que está devendo, não só 1 mês).
  const totalEmAberto = base.filter(r => emAtraso(r) && atrasado(r)).reduce((s2, r) => s2 + Number(r.valor_honorario || 0) * Math.max(1, Number(r.meses_atraso || 1)), 0)
  const filtered = base.filter(r => {
    if (!emAtraso(r)) return false
    if (!busca.trim()) return true
    const q = busca.toLowerCase()
    return s(r.emp_nome).toLowerCase().includes(q) || s(r.responsavel).toLowerCase().includes(q) || s(r.lead_nome).toLowerCase().includes(q)
  })

  // Ordenação por cabeçalho (clique alterna asc/desc)
  const COLS: { label: string; key: string | null }[] = [
    { label: 'Empresa', key: 'empresa' }, { label: 'Honorário', key: 'honorario' },
    { label: 'Vencimento', key: 'vencimento' },
    { label: 'Status', key: 'status' },
    // 06/11/2026 (usuário): organizar A vencer pela data do lembrete e mostrar se saiu por WhatsApp e e-mail
    ...(aba === 'avencer' ? [{ label: 'Lembrete', key: 'lembrete' }] : []),
    { label: 'Cobrança Asaas', key: null }, { label: '', key: null },
  ]
  const sortKey = (r: Row, key: string): string | number => {
    switch (key) {
      case 'empresa': return (s(r.emp_nome) || s(r.lead_nome)).toLowerCase()
      case 'responsavel': return s(r.responsavel).toLowerCase()
      case 'telefone': return s(r.emp_telefone) || s(r.whatsapp)
      case 'honorario': return Number((aba === 'avencer' ? boleto(r)?.valor : null) ?? r.valor_honorario ?? 0)
      case 'vencimento': return s(aba === 'avencer' ? boleto(r)?.vencimento : r.proximo_vencimento)
      case 'lembrete': return s(envios?.lembretes?.[s(r.lead_id)]?.quando)
      case 'prazo': return s(r.prazo_prometido)
      case 'status': return ({ atrasado: 0, a_vencer: 1, em_dia: 2 } as Record<string, number>)[s(r.status_global || r.financeiro_status)] ?? 9
      default: return ''
    }
  }
  const ordenar = (a: Row, b: Row) => {
    const va = sortKey(a, sort.key), vb = sortKey(b, sort.key)
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sort.dir
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * sort.dir
  }
  const sorted = [...filtered].sort(ordenar)
  const listaAVencer = [...filtradosAVencer].sort(ordenar)
  const toggleSort = (key: string) => setSort(cur => cur.key === key ? { key, dir: (cur.dir === 1 ? -1 : 1) } : { key, dir: 1 })

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-5 gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-white flex items-center gap-2" style={{ letterSpacing: '-0.02em' }}><AlertTriangle size={22} className="text-[#f87171]" /> Cobrança</h1>
          <p className="text-gray-500 text-sm mt-0.5">{rows === null ? 'Carregando...' : aba === 'avencer' ? `${listaAVencer.length} boleto(s) de honorário a vencer em ${mesNome}` : `${filtered.length} cliente(s) ${aba === 'nauta' ? 'da Nauta Contabilidade' : 'em atraso'} · R$ ${totalEmAberto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} em aberto`}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {aba === 'atuan' && envios?.whats && (() => {
            const pendentes = filtered.filter(r => !(envios.cobradosHoje ?? []).includes(s(r.lead_id))).length
            const massa = envios.cobrancaEmMassa
            return massa ? (
              <span className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl text-xs font-bold" style={{ background: 'rgba(37,211,102,0.12)', color: '#16a34a' }}>
                <Loader2 size={13} className="animate-spin" /> Cobrando… {massa.feitos}/{massa.total}
              </span>
            ) : (
              <>
              <button onClick={() => setCobrar('selecionados')} disabled={!marcados.size}
                title={marcados.size ? 'Escolher a mensagem e enviar só para as empresas marcadas' : 'Marque as empresas na lista (caixinha à esquerda)'}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-sm font-bold disabled:opacity-40" style={{ background: '#0ea5e9', color: '#fff' }}>
                <Send size={14} /> Cobrar selecionados ({marcados.size})
              </button>
              <button onClick={() => setCobrar('todos')} disabled={!pendentes}
                title={pendentes ? 'Enviar a mensagem escolhida para todos que ainda não foram cobrados hoje' : 'Todos já foram cobrados hoje'}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-sm font-bold disabled:opacity-40" style={{ background: '#25D366', color: '#fff' }}>
                <Send size={14} /> Cobrar todos ({pendentes})
              </button>
              </>
            )
          })()}
          {aba === 'avencer' && envios?.whats && (() => {
            const pendentes = listaAVencer.filter(r => !(envios.lembradosHoje ?? []).includes(s(r.lead_id))).length
            const massa = envios.cobrancaEmMassa
            return massa ? (
              <span className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl text-xs font-bold" style={{ background: 'rgba(37,211,102,0.12)', color: '#16a34a' }}>
                <Loader2 size={13} className="animate-spin" /> Enviando… {massa.feitos}/{massa.total}
              </span>
            ) : (
              <button onClick={() => lembrarTodos(pendentes)} disabled={!pendentes}
                title={pendentes ? 'Enviar o lembrete (com PIX e boleto) para todos que ainda não foram lembrados hoje' : 'Todos já foram lembrados hoje'}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-sm font-bold disabled:opacity-40" style={{ background: '#25D366', color: '#fff' }}>
                <Send size={14} /> Lembrar todos ({pendentes})
              </button>
            )
          })()}
          {asaas?.configurado && (
            <span className="text-[10px] font-bold uppercase tracking-wide px-2 h-6 inline-flex items-center rounded-md"
              style={asaas.ambiente === 'production'
                ? { background: 'rgba(34,197,94,0.12)', color: '#22c55e' }
                : { background: 'rgba(251,191,36,0.12)', color: '#fbbf24' }}>
              Asaas · {asaas.ambiente === 'production' ? 'produção' : 'sandbox (teste)'}
            </span>
          )}
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar empresa ou responsável..."
              className="h-10 pl-9 pr-4 rounded-xl text-sm text-white placeholder-gray-600 outline-none w-72" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }} />
          </div>
        </div>
      </div>

      {/* Abas por escritório */}
      <div className="flex items-end gap-1 mb-5 border-b" style={{ borderColor: 'var(--sys-border)' }}>
        {([['atuan', 'Vencidos', qtdAtuan], ['avencer', 'A vencer', base.filter(aVencer).length], ['nauta', 'Nauta Contabilidade', qtdNauta]] as const).map(([id, label, n]) => (
          <button key={id} onClick={() => { setAba(id); setMarcados(new Set()); if (id === 'avencer') setSort({ key: 'lembrete', dir: -1 }) }}
            className="px-4 py-2.5 text-sm font-bold -mb-px border-b-2 transition-colors"
            style={{ borderColor: aba === id ? '#F47920' : 'transparent', color: aba === id ? '#F47920' : '#64748b' }}>
            {label} <span className="ml-1 text-[11px] font-semibold opacity-70">{rows ? n : '·'}</span>
          </button>
        ))}
      </div>
      {/* Cartão recorrente em lote (28/11/2026) */}
      {aba !== 'nauta' && (marcados.size > 0 || lote) && (
        <div className="mb-3 rounded-xl p-3 flex flex-wrap items-center gap-2" style={{ background: 'rgba(14,165,233,0.08)', border: '1px solid rgba(14,165,233,0.3)' }}>
          <CreditCard size={15} className="text-[#0ea5e9]" />
          {marcados.size > 0 ? (
            <>
              <span className="text-xs font-semibold text-gray-200">{marcados.size} marcada(s) — cartão de crédito recorrente:</span>
              <button onClick={() => loteCartao(true)} disabled={!!lote && !lote.fim} className="h-8 px-3 rounded-lg text-xs font-bold text-white disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #0ea5e9, #0284c7)' }}>Ativar e enviar link</button>
              <button onClick={() => loteCartao(false)} disabled={!!lote && !lote.fim} className="h-8 px-3 rounded-lg text-xs font-semibold disabled:opacity-50" style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171' }}>Voltar para boleto/PIX</button>
              <button onClick={() => setMarcados(new Set())} className="h-8 px-3 rounded-lg text-xs text-gray-400 hover:text-white">Limpar seleção</button>
            </>
          ) : null}
          {lote && (
            <span className="text-xs text-gray-300 ml-auto inline-flex items-center gap-2">
              {!lote.fim && <Loader2 size={12} className="animate-spin" />}
              Lote cartão ({lote.ativar ? 'ativar' : 'voltar p/ boleto'}): {lote.feitos}/{lote.total}{lote.fim ? ' — concluído' : ''}
              <button onClick={() => setLoteAberto(v => !v)} className="underline text-[#0ea5e9]">{loteAberto ? 'ocultar' : 'detalhes'}</button>
              {lote.fim && <button onClick={() => setLote(null)} className="text-gray-500 hover:text-white"><X size={12} /></button>}
            </span>
          )}
          {lote && loteAberto && lote.itens.length > 0 && (
            <ul className="w-full mt-1 space-y-0.5 max-h-48 overflow-y-auto">
              {lote.itens.map((i, k) => <li key={k} className="text-[11px]" style={{ color: i.ok ? '#86efac' : '#f87171' }}>{i.ok ? '✓' : '✗'} {i.empresa} — {i.msg}</li>)}
            </ul>
          )}
        </div>
      )}

      {aba === 'nauta' && rows !== null && (
        <p className="text-xs text-gray-500 mb-3 -mt-2 text-center">Clientes da Nauta Contabilidade: cobrança manual, fora do Asaas e da régua. Use <b>Marcar pago</b> quando o cliente pagar.</p>
      )}

      {rows === null ? (
        <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[color:var(--sys-accent)]" /></div>
      ) : (aba === 'avencer' ? listaAVencer : filtered).length === 0 ? (
        <div className="text-center py-20 text-gray-600">
          <DollarSign size={32} className="mx-auto mb-3 opacity-40" />
          <p className="text-sm">Nenhum cliente neste filtro. Eles entram aqui ao concluir o onboarding.</p>
        </div>
      ) : (
        <div className="rounded-2xl overflow-x-auto" style={{ border: '1px solid var(--sys-border)', background: 'var(--sys-surface)' }}>
          <table className="w-full text-sm whitespace-nowrap">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--sys-border)' }}>
                {aba !== 'nauta' && (
                  <th className="pl-4 py-3 w-8">
                    <input type="checkbox" title="Marcar/desmarcar todos da lista" className="w-4 h-4 accent-[#0ea5e9] cursor-pointer"
                      checked={(aba === 'avencer' ? listaAVencer : sorted).length > 0 && (aba === 'avencer' ? listaAVencer : sorted).every(r => marcados.has(s(r.lead_id)))}
                      onChange={e => setMarcados(e.target.checked ? new Set((aba === 'avencer' ? listaAVencer : sorted).map(r => s(r.lead_id))) : new Set())} />
                  </th>
                )}
                {COLS.map((col, i) => col.key ? (
                  <th key={i} onClick={() => toggleSort(col.key!)}
                    className="text-left text-[11px] font-bold uppercase tracking-wide text-gray-500 px-4 py-3 cursor-pointer select-none hover:text-gray-300 transition-colors">
                    <span className="inline-flex items-center gap-1">
                      {col.label}
                      {sort.key === col.key
                        ? (sort.dir === 1 ? <ChevronUp size={13} className="text-[color:var(--sys-accent)]" /> : <ChevronDown size={13} className="text-[color:var(--sys-accent)]" />)
                        : <ChevronsUpDown size={12} className="opacity-30" />}
                    </span>
                  </th>
                ) : (
                  <th key={i} className="text-left text-[11px] font-bold uppercase tracking-wide text-gray-500 px-4 py-3">{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(aba === 'avencer' ? listaAVencer : sorted).map(r => {
                const meses = Number(r.meses_atraso ?? 0)
                const bol = aba === 'avencer' ? boleto(r) : null // A vencer: valor e vencimento do boleto do mês
                const tel = s(r.emp_telefone) || s(r.whatsapp)
                return (
                  <tr key={s(r.lead_id)} onClick={() => setCobranca(r)}
                    className="cursor-pointer transition-colors hover:bg-white/[0.03]" style={{ borderBottom: '1px solid var(--sys-surface-4)' }}>
                    {aba !== 'nauta' && (
                      <td className="pl-4 py-3 w-8" onClick={e => e.stopPropagation()}>
                        <input type="checkbox" className="w-4 h-4 accent-[#0ea5e9] cursor-pointer" checked={marcados.has(s(r.lead_id))}
                          onChange={() => marcar(s(r.lead_id))}
                          title={(envios?.cobradosHoje ?? []).includes(s(r.lead_id)) ? 'Já cobrado hoje (não recebe de novo hoje)' : 'Marcar para a cobrança'} />
                      </td>
                    )}
                    <td className="px-4 py-3 font-semibold text-white">{s(r.emp_nome) || s(r.lead_nome) || '—'}</td>
                    <td className="px-4 py-3 text-[#22c55e] font-bold">{money(bol ? bol.valor : r.valor_honorario)}</td>
                    <td className="px-4 py-3 text-gray-400">{dataBR(bol ? bol.vencimento : r.proximo_vencimento)}</td>
                    <td className="px-4 py-3"><StatusBadge status={bol && !atrasado(r) ? 'a_vencer' : s(r.status_global || r.financeiro_status)} meses={meses} /></td>
                    {aba === 'avencer' && <td className="px-4 py-3"><LembreteCell l={envios?.lembretes?.[s(r.lead_id)]} /></td>}
                    <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                      {aba === 'nauta' ? <span className="text-[11px] text-gray-500">Cobrança manual</span> : (
                        <AsaasCell item={asaas?.resumo[s(r.lead_id)]} configurado={!!asaas?.configurado} pixAuto={envios?.pixAuto[s(r.lead_id)]}
                          syncing={syncing === s(r.lead_id)} onSync={() => syncLead(s(r.lead_id))} />
                      )}
                    </td>
                    <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                      {(() => {
                        const lid = s(r.lead_id)
                        const ult = envios?.envios[lid]
                        const tipo: TipoEnvioCobranca = s(r.status_global || r.financeiro_status) === 'atrasado' ? 'atraso' : 'lembrete'
                        return (
                          <div className="flex items-center gap-2">
                            <button onClick={() => setPago(bol ? { ...r, proximo_vencimento: bol.vencimento, valor_honorario: bol.valor } : r)} title="Marcar como pago (dá baixa na cobrança do mês)"
                              className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg" style={{ background: '#69a8d9', color: '#fff' }}>
                              <Check size={12} /> Marcar pago
                            </button>
                            {aba === 'atuan' && tipo === 'atraso' && asaas?.configurado && (
                              <button onClick={() => setLinkAtraso(r)} disabled={gerando === lid}
                                title="Envia ao cliente o PIX/boleto do honorário atrasado (com ou sem multa e juros, vence em 3 dias)"
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg disabled:opacity-40" style={{ background: '#F47920', color: '#fff' }}>
                                {gerando === lid ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} Enviar link
                              </button>
                            )}
                            {aba === 'avencer' && envios?.whats && ((envios.lembradosHoje ?? []).includes(lid) ? (
                              <button disabled title="Link já enviado hoje — libera de novo amanhã"
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg opacity-40 cursor-not-allowed" style={{ background: '#F47920', color: '#fff' }}>
                                <Check size={12} /> Link enviado hoje
                              </button>
                            ) : (
                              <button onClick={() => lembrar(r)} disabled={lembrando === lid}
                                title="Envia ao cliente o boleto e a chave PIX do honorário do mês (WhatsApp + e-mail)"
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg disabled:opacity-40" style={{ background: '#F47920', color: '#fff' }}>
                                {lembrando === lid ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} Enviar link
                              </button>
                            ))}
                            {aba === 'nauta' ? null : envios?.whats ? (
                              (envios.cobradosHoje ?? []).includes(lid) ? (
                                <button disabled title="Já cobrado hoje — libera de novo amanhã"
                                  className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg opacity-40 cursor-not-allowed" style={{ background: '#25D366', color: '#fff' }}>
                                  <Check size={12} /> Cobrado hoje
                                </button>
                              ) : (
                                <button onClick={() => setCobrar(r)} title="Escolher a mensagem de cobrança e enviar (WhatsApp + e-mail, sem link)"
                                  className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg" style={{ background: '#25D366', color: '#fff' }}>
                                  <Send size={12} /> Cobrar
                                </button>
                              )
                            ) : s(r.status_global || r.financeiro_status) === 'atrasado' && (
                              <a href={`https://wa.me/55${waDigits(tel)}?text=${encodeURIComponent(msgCobranca(s(r.lead_nome) || s(r.responsavel), meses))}`} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg" style={{ background: '#25D366', color: '#fff' }}>
                                <MessageCircle size={12} /> Enviar cobrança
                              </a>
                            )}
                            {ult && (
                              <span className="text-[10px] text-gray-500 whitespace-nowrap" title={`Último envio: ${ult.tipo} por ${ult.canal}`}>
                                {ult.ok ? '✓' : '✗'} {rotuloEnvio(ult.tipo)} {ult.data.slice(8, 10)}/{ult.data.slice(5, 7)}
                              </span>
                            )}
                          </div>
                        )
                      })()}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {cobranca && <CobrancaModal row={cobranca} onClose={() => setCobranca(null)} onChanged={load} />}
      {cobrar && <CobrarModal alvo={cobrar}
        pendentes={(cobrar === 'selecionados' ? (rows ?? []).filter(r => marcados.has(s(r.lead_id))) : filtered).filter(r => !(envios?.cobradosHoje ?? []).includes(s(r.lead_id)))}
        onClose={() => setCobrar(null)} onEnviado={() => { if (cobrar === 'selecionados') setMarcados(new Set()); setCobrar(null); load() }} />}
      {linkAtraso && <LinkAtrasoModal row={linkAtraso} onClose={() => setLinkAtraso(null)} onConfirmar={sem => enviarLinkAtraso(linkAtraso, sem)} />}
      {pago && <PagoModal row={pago} onClose={() => setPago(null)} onSaved={() => { setPago(null); load() }} />}
    </div>
  )
}

// Célula "Cobrança Asaas": status da cobrança em aberto + link do boleto/PIX + sincronizar
const ASAAS_ST: Record<string, { label: string; color: string }> = {
  PENDING:          { label: 'Aguardando', color: '#fbbf24' },
  OVERDUE:          { label: 'Vencida',    color: '#f87171' },
  RECEIVED:         { label: 'Paga',       color: '#22c55e' },
  CONFIRMED:        { label: 'Paga',       color: '#22c55e' },
  RECEIVED_IN_CASH: { label: 'Paga',       color: '#22c55e' },
}
function AsaasCell({ item, configurado, syncing, onSync, pixAuto }: { item?: AsaasResumoItem; configurado: boolean; syncing: boolean; onSync: () => void; pixAuto?: string }) {
  if (!configurado) return <span className="text-gray-600 text-xs">—</span>
  const st = item ? (ASAAS_ST[item.status] ?? { label: item.status, color: '#9ca3af' }) : null
  return (
    <div className="flex items-center gap-2">
      {pixAuto === 'ACTIVE' && (
        <span className="inline-flex items-center gap-1 px-2 h-6 rounded-md text-[11px] font-bold" style={{ background: 'rgba(34,197,94,0.14)', color: '#22c55e' }} title="Débito automático via Pix ativo">
          <Zap size={11} /> Pix Automático
        </span>
      )}
      {pixAuto === 'CREATED' && (
        <span className="inline-flex items-center gap-1 px-2 h-6 rounded-md text-[11px] font-bold" style={{ background: 'rgba(167,139,250,0.14)', color: '#a78bfa' }} title="QR do Pix Automático gerado — aguardando o cliente autorizar">
          <Zap size={11} /> Pix Auto pendente
        </span>
      )}
      {st ? (
        <span className="inline-flex items-center px-2 h-6 rounded-md text-[11px] font-bold" style={{ background: `${st.color}22`, color: st.color }}>
          {st.label}{item?.vencimento ? ` · ${item.vencimento.slice(8, 10)}/${item.vencimento.slice(5, 7)}` : ''}
        </span>
      ) : (
        <span className="text-gray-500 text-[11px]">sem cobrança</span>
      )}
      {item?.invoice_url && (
        <a href={item.invoice_url} target="_blank" rel="noopener noreferrer" title="Abrir boleto / PIX"
          className="inline-flex items-center gap-1 text-[11px] font-bold px-2 h-6 rounded-md text-white" style={{ background: 'rgba(124,111,255,0.9)' }}>
          <ExternalLink size={11} /> Boleto/PIX
        </a>
      )}
      <button onClick={onSync} disabled={syncing} title={item ? 'Atualizar cobranças do Asaas' : 'Cadastrar no Asaas (cliente + assinatura mensal)'}
        className="w-6 h-6 rounded-md flex items-center justify-center text-gray-300 hover:text-white disabled:opacity-50"
        style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>
        <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
      </button>
    </div>
  )
}

const TIPOS = [
  { id: 'ligacao', label: 'Ligação', icon: Phone },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'email', label: 'E-mail', icon: Mail },
  { id: 'sms', label: 'SMS', icon: Smartphone },
]

// Popup rápido do botão "Pago": informa valor e data → dá baixa na competência em aberto do mês
function PagoModal({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const leadId = s(row.lead_id)
  const nome = s(row.emp_nome) || s(row.lead_nome) || '—'
  // competência a quitar = mês do vencimento em aberto (proximo_vencimento); fallback = mês atual
  const compVenc = (s(row.proximo_vencimento).slice(0, 7)) || new Date().toISOString().slice(0, 7)
  const [valor, setValor] = useState(row.valor_honorario != null ? String(row.valor_honorario) : '')
  const [pagoEm, setPagoEm] = useState(new Date().toISOString().slice(0, 10))
  const [saving, setSaving] = useState(false)
  const FS2 = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }
  const FIELD = 'w-full h-11 px-3 rounded-lg text-sm text-white placeholder-gray-600 outline-none'

  async function salvar() {
    if (!pagoEm) { alert('Informe a data do pagamento.'); return }
    setSaving(true)
    try { await addPagamento(leadId, compVenc, valor ? Number(valor) : null, pagoEm); onSaved() }
    catch { alert('Erro ao registrar o pagamento.'); setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-2xl p-6" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-black text-white flex items-center gap-2"><Check size={18} className="text-[#22c55e]" /> Marcar como pago</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={20} /></button>
        </div>
        <p className="text-sm text-gray-500 mb-4 text-center">{nome}<br />boleto que vence em <b className="text-gray-300">{row.proximo_vencimento ? dataBR(row.proximo_vencimento) : compVenc.split('-').reverse().join('/')}</b> · referente a <b className="text-gray-300">{referenciaDe(compVenc)?.extenso}</b></p>
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-gray-400 mb-1 uppercase tracking-wide">Valor pago</label>
            <input type="number" step="0.01" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={FIELD} style={FS2} />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-400 mb-1 uppercase tracking-wide">Data do pagamento</label>
            <input type="date" value={pagoEm} onChange={e => setPagoEm(e.target.value)} className={FIELD} style={{ ...FS2, colorScheme: 'dark' }} />
          </div>
          <button onClick={salvar} disabled={saving}
            className="w-full h-11 rounded-xl text-sm font-bold text-white inline-flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Confirmar pagamento
          </button>
        </div>
      </div>
    </div>
  )
}

function CobrancaModal({ row, onClose, onChanged }: { row: Row; onClose: () => void; onChanged: () => void }) {
  const leadId = s(row.lead_id)
  const nome = s(row.emp_nome) || s(row.lead_nome)
  const [pagamentos, setPagamentos] = useState<PagamentoRow[]>([])
  const [eventos, setEventos] = useState<EventoRow[]>([])
  const [enviosLead, setEnviosLead] = useState<EnvioRow[]>([])
  const [pixAuto, setPixAuto] = useState<PixAutoRow | null>(null)
  const [cartao, setCartao] = useState<CartaoRecorrenteRow | null>(null)
  const [cartaoBusy, setCartaoBusy] = useState(false)
  const [pixBusy, setPixBusy] = useState(false)
  const [envBusy, setEnvBusy] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [loading, setLoading] = useState(true)

  // form pagamento
  const [comp, setComp] = useState('')
  const [valorPg, setValorPg] = useState(row.valor_honorario != null ? String(row.valor_honorario) : '')
  const [pagoEm, setPagoEm] = useState('')
  // form evento
  const [tipo, setTipo] = useState('ligacao')
  const [descricao, setDescricao] = useState('')
  const [prazo, setPrazo] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    Promise.all([listPagamentos(leadId), listEventos(leadId), listEnviosCobranca(leadId).catch(() => [] as EnvioRow[]), getPixAutomatico(leadId).catch(() => null)])
      .then(([p, e, env, pa]) => { setPagamentos(p); setEventos(e); setEnviosLead(env); setPixAuto(pa) })
    getCartaoRecorrente(leadId).then(setCartao).catch(() => setCartao(null))
      .finally(() => setLoading(false))
  }, [leadId])
  useEffect(() => { load() }, [load])

  const FS = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }
  const FIELD = 'w-full h-10 px-3 rounded-lg text-sm text-white placeholder-gray-600 outline-none'

  async function salvarPagamento() {
    if (!comp) { alert('Selecione o mês do vencimento do boleto.'); return }
    setSaving(true)
    try { await addPagamento(leadId, comp, valorPg ? Number(valorPg) : null, pagoEm || null); setComp(''); setPagoEm(''); load(); onChanged() }
    catch { alert('Erro ao registrar pagamento.') }
    finally { setSaving(false) }
  }
  async function excluirPagamento(id: string) {
    if (!confirm('Excluir este pagamento?')) return
    try { await deletePagamento(leadId, id); load(); onChanged() } catch { alert('Erro.') }
  }
  // Régua / Pix Automático (dentro do modal)
  async function enviarTipo(t: TipoEnvioCobranca) {
    setEnvBusy(t)
    try {
      const r = await enviarCobrancaAgora(leadId, t)
      const falha = r.envios.filter(x => !x.ok)
      if (falha.length) alert('Falha no envio:\n' + falha.map(f => `• ${f.canal}: ${f.erro}`).join('\n'))
      load(); onChanged()
    } catch (e) { alert('Envio: ' + ((e as Error).message || 'erro')) }
    finally { setEnvBusy(null) }
  }
  async function gerarQr() {
    setPixBusy(true)
    try { setPixAuto(await gerarPixAutomatico(leadId)); onChanged() }
    catch (e) { alert('Pix Automático: ' + ((e as Error).message || 'erro')) }
    finally { setPixBusy(false) }
  }
  async function cancelarPa() {
    if (!confirm('Cancelar a autorização de Pix Automático deste cliente? Ele volta para boleto/PIX normal.')) return
    setPixBusy(true)
    try { await cancelarPixAutomatico(leadId); setPixAuto(null); onChanged() }
    catch (e) { alert('Pix Automático: ' + ((e as Error).message || 'erro')) }
    finally { setPixBusy(false) }
  }
  async function ativarCartao() {
    if (!confirm('Ativar o pagamento recorrente no CARTÃO DE CRÉDITO para este cliente?\n\nA assinatura no Asaas passa a ser no cartão e o cliente recebe agora, por WhatsApp e e-mail, o link para pagar a próxima mensalidade e cadastrar o cartão. As seguintes são cobradas no cartão automaticamente.')) return
    setCartaoBusy(true)
    try {
      const r = await setCartaoRecorrente(leadId, true, true); setCartao(r); onChanged()
      const falha = (r.envio?.envios ?? []).filter(x => !x.ok)
      alert(!r.link ? 'Cartão ativado, mas não há fatura em aberto para mandar o link agora — ele vai na próxima cobrança.' : falha.length ? 'Cartão ativado, mas falhou o envio:\n' + falha.map(f => `• ${f.canal}: ${f.erro}`).join('\n') : 'Cartão recorrente ativado e link enviado ao cliente. ✅')
    } catch (e) { alert('Cartão recorrente: ' + ((e as Error).message || 'erro')) }
    finally { setCartaoBusy(false) }
  }
  async function desativarCartao() {
    if (!confirm('Voltar este cliente para boleto/PIX (sem cartão recorrente)?')) return
    setCartaoBusy(true)
    try { setCartao(await setCartaoRecorrente(leadId, false)); onChanged() }
    catch (e) { alert('Cartão recorrente: ' + ((e as Error).message || 'erro')) }
    finally { setCartaoBusy(false) }
  }
  function copiarPix() {
    if (!pixAuto?.payload) return
    navigator.clipboard?.writeText(pixAuto.payload).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000) })
  }
  async function salvarEvento() {
    if (!descricao.trim()) { alert('Descreva o que foi combinado.'); return }
    setSaving(true)
    try { await addEvento(leadId, tipo, descricao.trim(), prazo || null); setDescricao(''); setPrazo(''); load(); onChanged() }
    catch { alert('Erro ao registrar evento.') }
    finally { setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-black text-white">Ações de cobrança</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={20} /></button>
        </div>
        <p className="text-sm text-gray-500 mb-5">{nome} · honorário {money(row.valor_honorario)}/mês</p>

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 size={22} className="animate-spin text-[color:var(--sys-accent)]" /></div>
        ) : (
          <div className="grid md:grid-cols-2 gap-5">
            {/* Pagamentos */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-2">Histórico de pagamentos</p>
              <div className="space-y-1.5 mb-3 max-h-44 overflow-y-auto">
                {pagamentos.length === 0 ? <p className="text-gray-600 text-xs">Nenhum pagamento registrado.</p> : pagamentos.map(p => (
                  <div key={p.id} className="flex items-center justify-between gap-2 p-2 rounded-lg text-sm" style={{ background: 'var(--sys-surface-3)' }}>
                    <span className="text-gray-200" title="Mês do vencimento · mês dos serviços">Venc. {p.competencia.split('-').reverse().join('/')} <span className="text-gray-500 text-xs">· ref. {referenciaDe(p.competencia)?.curto ?? '—'}</span></span>
                    <span className="text-[#22c55e] text-xs font-bold">{p.dispensado ? <span className="text-gray-500 font-semibold" title="Cobrança excluída — mês não cobrado">dispensado</span> : money(p.valor)}</span>
                    <button onClick={() => excluirPagamento(p.id)} className="text-red-400 hover:text-red-300"><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
                <p className="text-[11px] font-bold text-gray-400">Registrar pagamento</p>
                <div>
                  <label className="block text-[11px] text-gray-500 mb-0.5">Mês do vencimento do boleto</label>
                  <input type="month" value={comp} onChange={e => setComp(e.target.value)} className={FIELD} style={{ ...FS, colorScheme: 'dark' }} />
                  {comp && <p className="text-[11px] text-gray-500 mt-0.5">Referente aos serviços de <b className="text-gray-300">{referenciaDe(comp)?.extenso}</b></p>}
                </div>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label className="block text-[11px] text-gray-500 mb-0.5">Valor</label>
                    <input type="number" step="0.01" value={valorPg} onChange={e => setValorPg(e.target.value)} placeholder="0,00" className={FIELD} style={FS} />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[11px] text-gray-500 mb-0.5">Pago em</label>
                    <input type="date" value={pagoEm} onChange={e => setPagoEm(e.target.value)} className={FIELD} style={{ ...FS, colorScheme: 'dark' }} />
                  </div>
                </div>
                <button onClick={salvarPagamento} disabled={saving} className="w-full h-9 rounded-lg text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60" style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
                  <Plus size={13} /> Registrar pagamento
                </button>
              </div>
            </div>

            {/* Eventos */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-2">Eventos de cobrança</p>
              <div className="space-y-1.5 mb-3 max-h-44 overflow-y-auto">
                {eventos.length === 0 ? <p className="text-gray-600 text-xs">Nenhum evento registrado.</p> : eventos.map(ev => {
                  const T = TIPOS.find(t => t.id === ev.tipo)
                  const Icon = T?.icon ?? Phone
                  return (
                    <div key={ev.id} className="p-2 rounded-lg text-sm" style={{ background: 'var(--sys-surface-3)' }}>
                      <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                        <Icon size={12} className="text-[color:var(--sys-accent)]" /> <b className="text-gray-300">{T?.label ?? ev.tipo}</b>
                        <span className="ml-auto">{format(new Date(ev.criado_em), 'dd/MM HH:mm', { locale: ptBR })}</span>
                      </div>
                      <p className="text-gray-200 text-xs mt-1 whitespace-pre-wrap">{ev.descricao}</p>
                      {ev.prazo_pagamento && <p className="text-[11px] text-[#fbbf24] mt-1 flex items-center gap-1"><CalendarClock size={11} /> Prazo: {dataBR(ev.prazo_pagamento)}</p>}
                    </div>
                  )
                })}
              </div>
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
                <p className="text-[11px] font-bold text-gray-400">Registrar acionamento</p>
                <div className="flex gap-1.5">
                  {TIPOS.map(t => (
                    <button key={t.id} onClick={() => setTipo(t.id)} title={t.label}
                      className="flex-1 h-8 rounded-lg flex items-center justify-center"
                      style={{ background: tipo === t.id ? 'color-mix(in srgb, var(--sys-accent) 15%, transparent)' : 'var(--sys-surface-3)', border: `1px solid ${tipo === t.id ? 'color-mix(in srgb, var(--sys-accent) 40%, transparent)' : 'var(--sys-border-2)'}`, color: tipo === t.id ? 'var(--sys-accent)' : '#9ca3af' }}>
                      <t.icon size={14} />
                    </button>
                  ))}
                </div>
                <textarea value={descricao} onChange={e => setDescricao(e.target.value)} placeholder="O que foi combinado..." rows={2}
                  className="w-full px-3 py-2 rounded-lg text-sm text-white placeholder-gray-600 outline-none resize-none" style={FS} />
                <div>
                  <label className="block text-[11px] text-gray-500 mb-0.5">Prazo prometido (opcional)</label>
                  <input type="date" value={prazo} onChange={e => setPrazo(e.target.value)} className={FIELD} style={{ ...FS, colorScheme: 'dark' }} />
                </div>
                <button onClick={salvarEvento} disabled={saving} className="w-full h-9 rounded-lg text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60" style={{ background: 'linear-gradient(135deg, var(--sys-accent), var(--sys-accent-2))' }}>
                  <Plus size={13} /> Registrar acionamento
                </button>
              </div>
            </div>

            {/* Régua: enviar agora + histórico de envios */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-2">Enviar cobrança (WhatsApp da Nauta)</p>
              <div className="flex gap-1.5 mb-3">
                {([['lembrete', 'Lembrete'], ['vencimento', 'Vence hoje'], ['atraso', 'Em atraso']] as [TipoEnvioCobranca, string][]).map(([t, label]) => (
                  <button key={t} onClick={() => enviarTipo(t)} disabled={envBusy !== null}
                    className="flex-1 h-9 rounded-lg text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ background: t === 'atraso' ? '#ef4444' : '#25D366' }}>
                    {envBusy === t ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} {label}
                  </button>
                ))}
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {enviosLead.length === 0 ? <p className="text-gray-600 text-xs">Nenhum envio ainda. A régua automática manda 3 dias antes, no dia e 3 dias após o vencimento.</p> : enviosLead.map(ev => (
                  <div key={ev.id} className="p-2 rounded-lg text-xs" style={{ background: 'var(--sys-surface-3)' }} title={ev.mensagem}>
                    <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                      <span style={{ color: ev.ok ? '#22c55e' : '#f87171' }}>{ev.ok ? '✓' : '✗'}</span>
                      <b className="text-gray-300 capitalize">{ev.tipo === 'disponivel' ? 'disponível' : ev.tipo}</b> · {ev.canal} · {ev.destino}
                      <span className="ml-auto">{format(new Date(ev.criado_em), 'dd/MM HH:mm', { locale: ptBR })}</span>
                    </div>
                    {ev.erro && <p className="text-[11px] text-[#f87171] mt-0.5">{ev.erro}</p>}
                  </div>
                ))}
              </div>
            </div>

            {/* Cartão de crédito recorrente (28/11/2026) */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-2 flex items-center gap-1.5"><CreditCard size={12} className="text-[#0ea5e9]" /> Cartão de crédito recorrente</p>
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
                {cartao?.ativo ? (
                  <>
                    <p className="text-xs text-gray-300">Status: <b style={{ color: '#0ea5e9' }}>ATIVO — mensalidades no cartão</b>{cartao.vencimento && <> · próxima {dataBR(cartao.vencimento)}</>}</p>
                    {cartao.link && <a href={cartao.link} target="_blank" rel="noopener noreferrer" className="block text-[11px] underline text-[#0ea5e9] break-all">{cartao.link}</a>}
                    <button onClick={desativarCartao} disabled={cartaoBusy} className="w-full h-8 rounded-lg text-[11px] font-semibold disabled:opacity-60" style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171' }}>
                      Voltar para boleto/PIX
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-gray-500">O cliente paga a próxima mensalidade pelo link com o cartão; o cartão fica salvo e as seguintes são cobradas nele automaticamente.</p>
                    <button onClick={ativarCartao} disabled={cartaoBusy || !cartao?.assinatura} title={cartao?.assinatura ? '' : 'Cliente sem assinatura no Asaas'}
                      className="w-full h-9 rounded-lg text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60" style={{ background: 'linear-gradient(135deg, #0ea5e9, #0284c7)' }}>
                      {cartaoBusy ? <Loader2 size={12} className="animate-spin" /> : <CreditCard size={12} />} Ativar cartão recorrente e enviar link
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Pix Automático */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-2 flex items-center gap-1.5"><Zap size={12} className="text-[#22c55e]" /> Pix Automático</p>
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
                {pixAuto ? (
                  <>
                    <p className="text-xs text-gray-300">
                      Status: <b style={{ color: pixAuto.status === 'ACTIVE' ? '#22c55e' : pixAuto.status === 'CREATED' ? '#a78bfa' : '#f87171' }}>{pixAuto.status === 'ACTIVE' ? 'ATIVO (débito automático)' : pixAuto.status === 'CREATED' ? 'QR gerado — aguardando o cliente pagar/autorizar' : pixAuto.status}</b>
                      {pixAuto.start_date && <> · débitos a partir de {dataBR(pixAuto.start_date)}</>}
                    </p>
                    {pixAuto.encoded_image && pixAuto.status === 'CREATED' && (
                      <img src={`data:image/png;base64,${pixAuto.encoded_image}`} alt="QR Pix Automático" className="w-36 h-36 rounded-lg bg-white p-1 mx-auto" />
                    )}
                    {pixAuto.payload && pixAuto.status === 'CREATED' && (
                      <button onClick={copiarPix} className="w-full h-9 rounded-lg text-xs font-bold text-white inline-flex items-center justify-center gap-1.5" style={{ background: 'rgba(124,111,255,0.9)' }}>
                        <Copy size={12} /> {copiado ? 'Copiado!' : 'Copiar PIX copia e cola (1º pagamento + autorização)'}
                      </button>
                    )}
                    {['CREATED', 'ACTIVE'].includes(pixAuto.status) && (
                      <button onClick={cancelarPa} disabled={pixBusy} className="w-full h-8 rounded-lg text-[11px] font-semibold disabled:opacity-60" style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171' }}>
                        Cancelar autorização
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs text-gray-500">O PIX das mensagens de cobrança já é o QR do Pix Automático: o cliente paga o mês em aberto e autoriza os débitos mensais. Aqui você pode gerar/ver o QR para mandar na mão.</p>
                    <button onClick={gerarQr} disabled={pixBusy} className="w-full h-9 rounded-lg text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60" style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
                      {pixBusy ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />} Gerar / ver QR do Pix Automático
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// Rótulo do último envio (régua, link ou cobrança manual "cobranca_N")
function rotuloEnvio(tipo: string) {
  if (tipo === 'disponivel') return 'disponível'
  if (tipo === 'prometido') return 'prazo prometido'
  const m = /^cobranca_(\d)(?:_d(\d+))?$/.exec(tipo) // régua: cobranca_N_dK
  return m ? `cobrança nível ${m[1]}${m[2] ? ` (régua ${m[2]} dias)` : ''}` : tipo
}

// Popup "Cobrar": escolhe 1 dos 5 modelos (leve → notificação final) e envia sem link de pagamento.
function CobrarModal({ alvo, pendentes, onClose, onEnviado }: { alvo: Row | 'todos' | 'selecionados'; pendentes: Row[]; onClose: () => void; onEnviado: () => void }) {
  const [modelo, setModelo] = useState(1)
  const [enviando, setEnviando] = useState(false)
  const sel = alvo === 'selecionados'
  const todos = alvo === 'todos' || sel
  const exemplo: Row | undefined = todos ? pendentes[0] : alvo
  const prev = (() => {
    const m = MODELOS_COBRANCA.find(x => x.id === modelo)!
    if (!exemplo) return m.texto
    const meses = Math.max(1, Number(exemplo.meses_atraso || 1))
    return preencherModelo(m.texto, {
      nome: (s(exemplo.responsavel) || s(exemplo.lead_nome) || 'cliente').trim().split(/\s+/)[0],
      empresa: s(exemplo.emp_nome) || s(exemplo.lead_nome), valor: money(Number(exemplo.valor_honorario || 0) * meses),
      venc: dataBR(exemplo.proximo_vencimento), meses,
    })
  })()
  const CORES = ['#69a8d9', '#88b87f', '#ffb752', '#F47920', '#d15b47']

  async function enviar() {
    if (todos && !confirm(`Enviar a mensagem "${MODELOS_COBRANCA[modelo - 1].titulo}" para ${pendentes.length} cliente(s) que ainda não foram cobrados hoje?\n\nO envio é feito aos poucos (1 a cada 1–2 minutos) para proteger o WhatsApp.`)) return
    setEnviando(true)
    try {
      if (todos) {
        const r = await cobrarTodosComModelo(modelo, sel ? pendentes.map(p => s(p.lead_id)) : undefined)
        alert(r.iniciado ? `Cobrança iniciada para ${r.total} cliente(s). Os envios acontecem em segundo plano — acompanhe pelo contador no topo.` : 'Nenhum cliente pendente de cobrança hoje.')
      } else {
        const r = await cobrarComModelo(s(alvo.lead_id), modelo)
        const falhas = r.envios.filter(e => !e.ok)
        if (falhas.length) alert('Enviado com falha em algum canal:\n' + r.envios.map(e => `${e.ok ? '✓' : '✗'} ${e.canal}${e.erro ? ': ' + e.erro : ''}`).join('\n'))
      }
      onEnviado()
    } catch (e) { alert('Cobrança: ' + ((e as Error).message || 'erro')); setEnviando(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl p-6" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <button onClick={onClose} className="absolute top-4 right-4 text-gray-500 hover:text-white"><X size={20} /></button>
        <div className="text-center mb-5">
          <h2 className="text-lg font-black text-white">{sel ? 'Cobrar selecionados' : todos ? 'Cobrar todos' : 'Cobrar cliente'}</h2>
          <p className="text-sm text-gray-500 mt-1">
            {sel ? `${pendentes.length} empresa(s) marcada(s) ainda não cobrada(s) hoje` : todos ? `${pendentes.length} cliente(s) em atraso ainda não cobrados hoje` : (s((alvo as Row).emp_nome) || s((alvo as Row).lead_nome))}
            {' · '}escolha a mensagem — vai por WhatsApp e e-mail, sem link de pagamento
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-5">
          <div className="space-y-2">
            {MODELOS_COBRANCA.map((m, i) => (
              <button key={m.id} onClick={() => setModelo(m.id)}
                className="w-full text-left rounded-xl px-3.5 py-2.5 transition-colors"
                style={{ background: modelo === m.id ? `color-mix(in srgb, ${CORES[i]} 16%, transparent)` : 'var(--sys-surface-3)', border: `1.5px solid ${modelo === m.id ? CORES[i] : 'var(--sys-border-2)'}` }}>
                <p className="text-sm font-bold text-white flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: CORES[i] }} /> {m.titulo}
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5 pl-[18px]">{m.descricao}</p>
              </button>
            ))}
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1.5">Prévia {todos && exemplo ? `(ex.: ${s(exemplo.emp_nome) || s(exemplo.lead_nome)})` : ''}</p>
            <div className="rounded-xl p-3.5 text-sm text-gray-300 whitespace-pre-line leading-relaxed" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>
              {prev.replace(/\*/g, '')}
            </div>
            <p className="text-[11px] text-gray-500 mt-2">Cada cliente recebe no máximo 1 cobrança por dia.</p>
          </div>
        </div>
        <div className="flex justify-center gap-2 mt-6">
          <button onClick={onClose} className="h-10 px-5 rounded-xl text-sm font-bold" style={{ background: '#ffb752', color: '#fff' }}>Cancelar</button>
          <button onClick={enviar} disabled={enviando || (todos && !pendentes.length)} className="h-10 px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50" style={{ background: '#25D366', color: '#fff' }}>
            {enviando ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {todos ? `Enviar para ${pendentes.length}` : 'Enviar cobrança'}
          </button>
        </div>
      </div>
    </div>
  )
}

// Confirmação do "Enviar link" do atraso, com a opção de tirar a multa e os juros
function LinkAtrasoModal({ row, onClose, onConfirmar }: { row: Row; onClose: () => void; onConfirmar: (semEncargos: boolean) => void }) {
  const [encargos, setEncargos] = useState(true)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl p-6 text-center" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <button onClick={onClose} className="absolute top-4 right-4 text-gray-500 hover:text-white"><X size={20} /></button>
        <h2 className="text-lg font-black text-white">Enviar link do atraso</h2>
        <p className="text-sm text-gray-500 mt-1">{s(row.emp_nome) || s(row.lead_nome)}</p>
        <p className="text-sm text-gray-300 mt-4">PIX e boleto do honorário em atraso, vencendo em 3 dias, por WhatsApp e e-mail.</p>
        <label className="mt-4 flex items-center justify-center gap-2.5 text-sm font-bold text-white cursor-pointer select-none">
          <input type="checkbox" checked={encargos} onChange={e => setEncargos(e.target.checked)} className="w-4 h-4 accent-[#F47920]" />
          Cobrar multa e juros
        </label>
        <p className="text-[11px] text-gray-500 mt-1.5">
          {encargos ? 'Honorário + multa 2% + juros 1% ao mês desde o vencimento original.' : 'Só o valor do honorário, sem multa e sem juros.'}
        </p>
        <div className="flex justify-center gap-2 mt-6">
          <button onClick={onClose} className="h-10 px-5 rounded-xl text-sm font-bold" style={{ background: '#ffb752', color: '#fff' }}>Cancelar</button>
          <button onClick={() => onConfirmar(!encargos)} className="h-10 px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2" style={{ background: '#F47920', color: '#fff' }}>
            <Link2 size={15} /> Enviar link
          </button>
        </div>
      </div>
    </div>
  )
}
