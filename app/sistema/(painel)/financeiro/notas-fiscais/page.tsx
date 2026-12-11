'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Loader2, Search, FileText, Plus, X, Download, RotateCcw, Ban, Trash2, AlertTriangle, Check } from 'lucide-react'

// 11/12/2026: Financeiro › Notas Fiscais — NFS-e da Atuan pelo motor fiscal (Padrão Nacional)

type Row = Record<string, unknown>
type Cliente = { id: string; nome: string; fantasia: string | null; doc: string; email: string | null; situacao: string | null }
type Dados = {
  perfil: string; emitente: { cnpj: string; razao: string } | null; padrao: { codigo: string; nbs: string; descricao: string }
  motor: boolean; notas: Row[]; clientes: Cliente[]
}

const s = (v: unknown) => String(v ?? '')
const brl = (v: unknown) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataHora = (v: unknown) => v ? format(new Date(s(v)), "dd/MM/yyyy HH:mm", { locale: ptBR }) : '—'
const mesAno = (v: unknown) => v ? format(new Date(s(v).slice(0, 10) + 'T12:00:00'), 'MMMM/yyyy', { locale: ptBR }) : '—'
function fmtDoc(d: string) {
  const x = d.replace(/\D/g, '')
  if (x.length === 14) return x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (x.length === 11) return x.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return d
}
function mascaraDoc(v: string) {
  const x = v.replace(/\D/g, '').slice(0, 14)
  if (x.length <= 11) return x.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  return x.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2')
}
const fmtCodigo = (c: string) => c.replace(/\D/g, '').replace(/^(\d{2})(\d{2})(\d{2})$/, '$1.$2.$3')
const fmtNbs = (c: string) => c.replace(/\D/g, '').replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3.$4')

const STATUS: Record<string, { label: string; color: string }> = {
  AUTORIZADA: { label: 'Autorizada', color: '#22c55e' },
  PROCESSANDO: { label: 'Emitindo…', color: '#69a8d9' },
  REJEITADA: { label: 'Rejeitada', color: '#f87171' },
  SEM_RESPOSTA: { label: 'Sem resposta', color: '#fbbf24' },
  CANCELADA: { label: 'Cancelada', color: '#9ca3af' },
}

const inputCls = 'w-full h-10 px-3 rounded-xl text-sm text-white placeholder-gray-600 outline-none'
const inputSty = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }

export default function NotasFiscaisPage() {
  const [d, setD] = useState<Dados | null>(null)
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todas')
  const [nova, setNova] = useState<Row | 'nova' | null>(null)
  const [cancelar, setCancelar] = useState<Row | null>(null)

  const load = useCallback(() => {
    fetch('/api/financeiro/notas-servico').then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null))
  }, [])
  useEffect(() => { load() }, [load])

  const notas = useMemo(() => d?.notas ?? [], [d])
  const lista = useMemo(() => notas.filter(r => {
    if (filtro !== 'todas' && r.status !== filtro) return false
    if (!busca.trim()) return true
    const q = busca.toLowerCase(); const qd = busca.replace(/\D/g, '')
    return [r.tomador_nome, r.descricao, r.numero].some(v => s(v).toLowerCase().includes(q)) || (!!qd && s(r.tomador_doc).includes(qd))
  }), [notas, busca, filtro])

  const autorizadas = notas.filter(r => r.status === 'AUTORIZADA')
  const totalMes = autorizadas.filter(r => s(r.emitida_em).slice(0, 7) === new Date().toISOString().slice(0, 7)).reduce((a, r) => a + Number(r.valor || 0), 0)

  async function excluir(r: Row) {
    if (!confirm(`Tirar da lista a nota rejeitada de ${s(r.tomador_nome)}?\n\nEla não existe na Receita (foi recusada).`)) return
    const res = await fetch(`/api/financeiro/notas-servico/${s(r.id)}`, { method: 'DELETE' })
    if (!res.ok) alert((await res.json().catch(() => ({}))).error || 'Não foi possível excluir.')
    load()
  }

  if (d && !d.emitente) {
    return (
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-black text-white flex items-center gap-2"><FileText size={22} className="text-[color:var(--sys-accent)]" /> Notas Fiscais</h1>
        <p className="text-gray-400 text-sm mt-4">O perfil <b className="text-white">{d.perfil}</b> não emite nota por aqui. Só a Atuan emite nota por aqui: troque para Atuan no menu do topo.</p>
      </div>
    )
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-5 gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-white flex items-center gap-2" style={{ letterSpacing: '-0.02em' }}><FileText size={22} className="text-[color:var(--sys-accent)]" /> Notas Fiscais</h1>
          <p className="text-gray-500 text-sm mt-0.5">
            {d === null ? 'Carregando...' : <>Emitente: <b className="text-gray-300">{d.emitente?.razao}</b> · {fmtDoc(d.emitente?.cnpj || '')} · {autorizadas.length} autorizada(s) · {brl(totalMes)} emitidos neste mês</>}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar tomador, nº..." className="h-10 pl-9 pr-4 rounded-xl text-sm text-white placeholder-gray-600 outline-none w-56" style={inputSty} />
          </div>
          <select value={filtro} onChange={e => setFiltro(e.target.value)} className="h-10 px-3 rounded-xl text-sm text-white outline-none cursor-pointer" style={inputSty}>
            <option value="todas" style={{ background: '#fff', color: '#1e293b' }}>Todas</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k} style={{ background: '#fff', color: '#1e293b' }}>{v.label}</option>)}
          </select>
          <button onClick={() => setNova('nova')} disabled={!d?.motor} className="h-10 px-4 rounded-xl text-sm font-bold text-white flex items-center gap-2 disabled:opacity-40" style={{ background: '#F47920' }}>
            <Plus size={16} /> Emitir nota
          </button>
        </div>
      </div>

      {d && !d.motor && (
        <div className="mb-4 rounded-xl px-4 py-3 text-sm flex items-center gap-2" style={{ background: 'rgba(251,191,36,0.1)', color: '#fbbf24' }}>
          <AlertTriangle size={16} /> O emissor fiscal ainda não está ligado neste servidor.
        </div>
      )}

      {d === null ? (
        <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[color:var(--sys-accent)]" /></div>
      ) : lista.length === 0 ? (
        <div className="text-center py-20 text-gray-500 text-sm">{notas.length ? 'Nenhuma nota neste filtro.' : 'Nenhuma nota emitida por aqui ainda. Clique em "Emitir nota".'}</div>
      ) : (
        <div className="rounded-2xl overflow-x-auto" style={{ border: '1px solid var(--sys-border)', background: 'var(--sys-surface)' }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--sys-border)' }}>
                {['Nº', 'Tomador', 'Competência', 'Valor', 'Emitida', 'Situação', ''].map(h =>
                  <th key={h} className="text-left text-[11px] font-bold uppercase tracking-wide text-gray-500 px-3 py-3 whitespace-nowrap">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {lista.map(r => {
                const st = STATUS[s(r.status)] ?? { label: s(r.status), color: '#9ca3af' }
                const id = s(r.id)
                return (
                  <tr key={id} className="hover:bg-white/[0.03] align-top" style={{ borderBottom: '1px solid var(--sys-surface-4)' }}>
                    <td className="px-3 py-3 font-bold text-white whitespace-nowrap">{s(r.numero) || '—'}</td>
                    <td className="px-3 py-3">
                      <p className="font-semibold text-white">{s(r.tomador_nome)}</p>
                      <p className="text-[11px] text-gray-500 mt-0.5">{fmtDoc(s(r.tomador_doc))}{r.origem === 'asaas' && <span className="ml-1.5 font-bold" style={{ color: '#69a8d9' }}>· Asaas</span>}</p>
                    </td>
                    <td className="px-3 py-3 text-gray-300 whitespace-nowrap capitalize">{mesAno(r.competencia)}</td>
                    <td className="px-3 py-3 text-white font-semibold whitespace-nowrap">{brl(r.valor)}</td>
                    <td className="px-3 py-3 text-gray-400 whitespace-nowrap">{dataHora(r.emitida_em || r.criado_em)}{r.criado_por ? <p className="text-[11px] text-gray-500">por {s(r.criado_por)}</p> : null}</td>
                    <td className="px-3 py-3 max-w-[280px]">
                      <span className="text-[11px] font-bold whitespace-nowrap" style={{ color: st.color }}>{st.label}</span>
                      {r.ambiente === 2 && <span className="ml-1.5 text-[10px] font-bold text-amber-400">TESTE</span>}
                      {(r.status === 'REJEITADA' || r.status === 'SEM_RESPOSTA') && !!r.motivo && <p className="text-[11px] text-gray-400 mt-1 leading-snug">{s(r.motivo)}</p>}
                      {r.status === 'CANCELADA' && <p className="text-[11px] text-gray-500 mt-1">{dataHora(r.cancelada_em)}{r.cancelada_por ? ` · ${s(r.cancelada_por)}` : ''}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5 justify-end">
                        {(!!r.chave || !!r.pdf_url) && (
                          <a href={r.pdf_url ? s(r.pdf_url) : `/api/financeiro/notas-servico/${id}/pdf`} target="_blank" rel="noreferrer" title="Abrir o PDF (DANFSE)" className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg" style={{ background: '#69a8d9', color: '#fff' }}>
                            <Download size={12} /> PDF
                          </a>
                        )}
                        {r.status === 'AUTORIZADA' && (
                          <button onClick={() => setCancelar(r)} title="Cancelar a nota" className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg" style={{ background: 'rgba(239,68,68,0.12)', color: '#f87171' }}>
                            <Ban size={12} /> Cancelar
                          </button>
                        )}
                        {r.origem !== 'asaas' && (r.status === 'REJEITADA' || r.status === 'SEM_RESPOSTA') && (
                          <button onClick={() => setNova(r)} title="Corrigir e emitir de novo" className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-7 rounded-lg" style={{ background: '#F47920', color: '#fff' }}>
                            <RotateCcw size={12} /> Tentar de novo
                          </button>
                        )}
                        {r.origem !== 'asaas' && r.status === 'REJEITADA' && (
                          <button onClick={() => excluir(r)} title="Tirar da lista" className="inline-flex items-center justify-center w-7 h-7 rounded-lg" style={{ background: 'rgba(239,68,68,0.12)', color: '#f87171' }}>
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {nova && d && <EmitirModal dados={d} nota={nova === 'nova' ? null : nova} onClose={() => setNova(null)} onFeito={load} />}
      {cancelar && <CancelarModal nota={cancelar} onClose={() => setCancelar(null)} onFeito={load} />}
    </div>
  )
}

function Modal({ titulo, onClose, children, largura = 560 }: { titulo: string; onClose: () => void; children: React.ReactNode; largura?: number }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <div className="w-full rounded-2xl max-h-[92vh] overflow-y-auto" style={{ maxWidth: largura, background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--sys-border)' }}>
          <h2 className="text-base font-black text-white">{titulo}</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

function Campo({ label, children, dica }: { label: string; children: React.ReactNode; dica?: string }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">{label}</span>
      {children}
      {dica && <span className="block text-[11px] text-gray-500 mt-1">{dica}</span>}
    </label>
  )
}

function mesAtual() {
  const h = new Date(Date.now() - 3 * 3600 * 1000)
  return h.toISOString().slice(0, 7)
}
const extensoMes = (ym: string) => ym ? format(new Date(ym + '-15T12:00:00'), 'MMMM/yyyy', { locale: ptBR }) : ''

function EmitirModal({ dados, nota, onClose, onFeito }: { dados: Dados; nota: Row | null; onClose: () => void; onFeito: () => void }) {
  const p = dados.padrao
  const [clienteId, setClienteId] = useState<string | null>(nota ? (s(nota.cliente_id) || null) : null)
  const [buscaCli, setBuscaCli] = useState('')
  const [doc, setDoc] = useState(nota ? mascaraDoc(s(nota.tomador_doc)) : '')
  const [nome, setNome] = useState(nota ? s(nota.tomador_nome) : '')
  const [email, setEmail] = useState(nota ? s(nota.tomador_email) : '')
  const [comp, setComp] = useState(nota?.competencia ? s(nota.competencia).slice(0, 7) : mesAtual())
  const [centavos, setCentavos] = useState(nota ? Math.round(Number(nota.valor) * 100) : 0)
  const [descricao, setDescricao] = useState(nota ? s(nota.descricao) : p.descricao.replace('{competencia}', extensoMes(mesAtual())))
  const [descTocada, setDescTocada] = useState(!!nota)
  const [codigo, setCodigo] = useState(fmtCodigo(nota ? s(nota.codigo_servico) : p.codigo))
  const [nbs, setNbs] = useState(fmtNbs(nota ? s(nota.nbs) : p.nbs))
  const [confirmar, setConfirmar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [resultado, setResultado] = useState<Row | null>(null)

  const sugestoes = useMemo(() => {
    const q = buscaCli.trim().toLowerCase(); const qd = buscaCli.replace(/\D/g, '')
    if (!q) return []
    return dados.clientes.filter(c => c.nome.toLowerCase().includes(q) || (c.fantasia || '').toLowerCase().includes(q) || (!!qd && c.doc.includes(qd))).slice(0, 8)
  }, [buscaCli, dados.clientes])

  function escolher(c: Cliente) {
    setClienteId(c.id); setDoc(mascaraDoc(c.doc)); setNome(c.nome); setEmail(c.email || ''); setBuscaCli('')
  }
  function mudarComp(v: string) {
    setComp(v)
    if (!descTocada) setDescricao(p.descricao.replace('{competencia}', extensoMes(v)))
  }

  const docLimpo = doc.replace(/\D/g, '')
  const problema = !docLimpo || (docLimpo.length !== 11 && docLimpo.length !== 14) ? 'Informe um CPF ou CNPJ válido do tomador.'
    : !nome.trim() ? 'Informe o nome do tomador.'
    : centavos <= 0 ? 'Informe o valor.'
    : !descricao.trim() ? 'Informe a descrição do serviço.'
    : codigo.replace(/\D/g, '').length !== 6 ? 'O código do serviço tem 6 dígitos (ex.: 17.02.02).'
    : nbs.replace(/\D/g, '') && nbs.replace(/\D/g, '').length !== 9 ? 'A NBS tem 9 dígitos (ex.: 1.1806.40.00).' : ''

  async function emitir() {
    setEnviando(true); setErro('')
    const corpo = { clienteId, tomadorDoc: docLimpo, tomadorNome: nome, tomadorEmail: email || null, valor: centavos / 100, descricao, codigo, nbs, competencia: comp ? comp + '-01' : null }
    try {
      const res = nota
        ? await fetch(`/api/financeiro/notas-servico/${s(nota.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'tentar', dados: corpo }) })
        : await fetch('/api/financeiro/notas-servico', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setErro(j.error || 'Erro ao emitir.'); setConfirmar(false); return }
      setResultado(j); onFeito()
    } catch { setErro('Sem resposta do servidor. Confira a lista antes de tentar de novo.') }
    finally { setEnviando(false) }
  }

  if (resultado) {
    const ok = resultado.status === 'AUTORIZADA'
    return (
      <Modal titulo={ok ? 'Nota autorizada' : 'A nota não saiu'} onClose={onClose}>
        {ok ? (
          <div className="text-center py-2">
            <div className="w-12 h-12 rounded-full mx-auto flex items-center justify-center" style={{ background: 'rgba(34,197,94,0.15)' }}><Check size={24} className="text-green-400" /></div>
            <p className="text-white font-bold mt-3">NFS-e nº {s(resultado.numero) || '—'} · {brl(resultado.valor)}</p>
            <p className="text-gray-400 text-sm mt-1">{s(resultado.tomador_nome)}</p>
            <a href={`/api/financeiro/notas-servico/${s(resultado.id)}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 mt-4 h-10 px-4 rounded-xl text-sm font-bold text-white" style={{ background: '#69a8d9' }}><Download size={15} /> Abrir PDF</a>
          </div>
        ) : (
          <div>
            <p className="text-sm font-bold" style={{ color: STATUS[s(resultado.status)]?.color }}>{STATUS[s(resultado.status)]?.label}</p>
            <p className="text-sm text-gray-300 mt-2 whitespace-pre-wrap">{s(resultado.motivo)}</p>
            <p className="text-[11px] text-gray-500 mt-3">A nota fica na lista com o botão &quot;Tentar de novo&quot; para corrigir.</p>
          </div>
        )}
        <div className="flex justify-end mt-5"><button onClick={onClose} className="h-10 px-4 rounded-xl text-sm font-bold text-white" style={{ background: 'var(--sys-surface-3)' }}>Fechar</button></div>
      </Modal>
    )
  }

  if (confirmar) {
    return (
      <Modal titulo="Confirmar emissão" onClose={() => !enviando && setConfirmar(false)}>
        <div className="rounded-xl px-4 py-3 text-sm flex items-start gap-2 mb-4" style={{ background: 'rgba(244,121,32,0.1)', color: '#F47920' }}>
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> A nota vai direto para a Receita (Emissor Nacional). Depois de autorizada, só sai por cancelamento.
        </div>
        <dl className="text-sm grid grid-cols-[120px_1fr] gap-y-2">
          <dt className="text-gray-500">Prestador</dt><dd className="text-white">{dados.emitente?.razao}</dd>
          <dt className="text-gray-500">Tomador</dt><dd className="text-white">{nome}<span className="text-gray-400"> · {fmtDoc(docLimpo)}</span></dd>
          <dt className="text-gray-500">Valor</dt><dd className="text-white font-bold">{brl(centavos / 100)}</dd>
          <dt className="text-gray-500">Serviço</dt><dd className="text-white">{codigo}{nbs ? ` · NBS ${nbs}` : ''}</dd>
          <dt className="text-gray-500">Descrição</dt><dd className="text-white whitespace-pre-wrap">{descricao}</dd>
          <dt className="text-gray-500">Impostos</dt><dd className="text-gray-300">Simples Nacional, sem retenção</dd>
        </dl>
        <div className="flex justify-end gap-2 mt-6">
          <button onClick={() => setConfirmar(false)} disabled={enviando} className="h-10 px-4 rounded-xl text-sm font-bold text-gray-300" style={{ background: 'var(--sys-surface-3)' }}>Voltar</button>
          <button onClick={emitir} disabled={enviando} className="h-10 px-5 rounded-xl text-sm font-bold text-white flex items-center gap-2 disabled:opacity-60" style={{ background: '#22c55e' }}>
            {enviando ? <><Loader2 size={15} className="animate-spin" /> Emitindo…</> : <><Check size={15} /> Emitir nota</>}
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal titulo={nota ? 'Corrigir e emitir de novo' : 'Emitir nota fiscal de serviço'} onClose={onClose}>
      <div className="space-y-4">
        <div className="relative">
          <Campo label="Cliente">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input value={buscaCli} onChange={e => setBuscaCli(e.target.value)} placeholder="Buscar cliente pelo nome ou CNPJ (ou preencha abaixo)" className={inputCls + ' pl-9'} style={inputSty} />
            </div>
          </Campo>
          {sugestoes.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 rounded-xl overflow-hidden shadow-xl" style={{ background: 'var(--sys-surface-2, #1a2b45)', border: '1px solid var(--sys-border-2)' }}>
              {sugestoes.map(c => (
                <button key={c.id} onClick={() => escolher(c)} className="w-full text-left px-3 py-2 hover:bg-white/[0.06]">
                  <p className="text-sm text-white font-semibold">{c.nome}{c.situacao && c.situacao !== 'ativo' ? <span className="text-[10px] text-gray-500 font-normal"> · {c.situacao}</span> : null}</p>
                  <p className="text-[11px] text-gray-500">{c.doc ? fmtDoc(c.doc) : 'sem CPF/CNPJ no cadastro'}{c.fantasia ? ` · ${c.fantasia}` : ''}</p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-[1fr_1.4fr] gap-3">
          <Campo label="CPF / CNPJ do tomador">
            <input value={doc} onChange={e => { setDoc(mascaraDoc(e.target.value)); setClienteId(null) }} inputMode="numeric" className={inputCls} style={inputSty} />
          </Campo>
          <Campo label="Nome / razão social">
            <input value={nome} onChange={e => setNome(e.target.value)} className={inputCls} style={inputSty} />
          </Campo>
        </div>
        <Campo label="E-mail do tomador" dica="Opcional: vai na nota.">
          <input value={email} onChange={e => setEmail(e.target.value)} type="email" className={inputCls} style={inputSty} />
        </Campo>

        <div className="grid grid-cols-2 gap-3">
          <Campo label="Competência">
            <input type="month" value={comp} onChange={e => mudarComp(e.target.value)} className={inputCls} style={{ ...inputSty, colorScheme: 'dark' }} />
          </Campo>
          <Campo label="Valor">
            <input value={centavos ? brl(centavos / 100) : ''} placeholder="R$ 0,00" inputMode="numeric"
              onChange={e => setCentavos(Number(e.target.value.replace(/\D/g, '').slice(0, 11)) || 0)} className={inputCls + ' font-bold'} style={inputSty} />
          </Campo>
        </div>

        <Campo label="Descrição do serviço">
          <textarea value={descricao} onChange={e => { setDescricao(e.target.value); setDescTocada(true) }} rows={3} className="w-full px-3 py-2 rounded-xl text-sm text-white outline-none resize-y" style={inputSty} />
        </Campo>

        <div className="grid grid-cols-2 gap-3">
          <Campo label="Código do serviço (cTribNac)" dica="17.02.02 = padrão das notas do escritório">
            <input value={codigo} onChange={e => setCodigo(e.target.value)} className={inputCls} style={inputSty} />
          </Campo>
          <Campo label="NBS" dica="1.1806.40.00 = padrão">
            <input value={nbs} onChange={e => setNbs(e.target.value)} className={inputCls} style={inputSty} />
          </Campo>
        </div>

        {erro && <p className="text-sm text-red-400">{erro}</p>}
        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-gray-500">{problema || 'Simples Nacional · ISS não retido · sem retenções federais'}</p>
          <button onClick={() => setConfirmar(true)} disabled={!!problema} className="h-10 px-5 rounded-xl text-sm font-bold text-white disabled:opacity-40 shrink-0" style={{ background: '#F47920' }}>Revisar e emitir</button>
        </div>
      </div>
    </Modal>
  )
}

const MOTIVOS = [
  { v: 1, label: 'Erro na emissão' },
  { v: 2, label: 'Serviço não prestado' },
  { v: 9, label: 'Outros' },
]

function CancelarModal({ nota, onClose, onFeito }: { nota: Row; onClose: () => void; onFeito: () => void }) {
  const [codigo, setCodigo] = useState(1)
  const [just, setJust] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')

  async function enviar(acao: 'cancelar' | 'registrar_cancelada') {
    if (acao === 'registrar_cancelada' && !confirm('Registrar como cancelada SEM cancelar na Receita?\n\nUse só se você já cancelou a nota direto no Emissor Nacional.')) return
    setEnviando(true); setErro('')
    try {
      const res = await fetch(`/api/financeiro/notas-servico/${s(nota.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao, codigoMotivo: codigo, justificativa: just }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setErro(j.error || 'Não foi possível cancelar.'); return }
      if (nota.origem === 'asaas') alert('Pedido de cancelamento enviado ao Asaas. A situação atualiza sozinha em alguns minutos.')
      onFeito(); onClose()
    } catch { setErro('Sem resposta do servidor. Confira a nota antes de tentar de novo.') }
    finally { setEnviando(false) }
  }

  return (
    <Modal titulo={`Cancelar NFS-e nº ${s(nota.numero) || '—'}`} onClose={() => !enviando && onClose()} largura={480}>
      <p className="text-sm text-gray-300">{s(nota.tomador_nome)} · <b className="text-white">{brl(nota.valor)}</b></p>
      <div className="space-y-4 mt-4">
        <Campo label="Motivo">
          <select value={codigo} onChange={e => setCodigo(Number(e.target.value))} className={inputCls + ' cursor-pointer'} style={inputSty}>
            {MOTIVOS.map(m => <option key={m.v} value={m.v} style={{ background: '#fff', color: '#1e293b' }}>{m.label}</option>)}
          </select>
        </Campo>
        <Campo label="Justificativa" dica="Mínimo 15 letras. Vai para a Receita.">
          <textarea value={just} onChange={e => setJust(e.target.value)} rows={3} className="w-full px-3 py-2 rounded-xl text-sm text-white outline-none resize-y" style={inputSty} />
        </Campo>
        {erro && <p className="text-sm text-red-400">{erro}</p>}
        <div className="flex items-center justify-between gap-2">
          {nota.origem === 'asaas' ? <span className="text-[11px] text-gray-500">Cancela pelo Asaas</span> :
          <button onClick={() => enviar('registrar_cancelada')} disabled={enviando} className="text-[11px] text-gray-500 hover:text-gray-300 underline">Já cancelei no portal: só registrar</button>}
          <button onClick={() => enviar('cancelar')} disabled={enviando || just.trim().length < 15} className="h-10 px-5 rounded-xl text-sm font-bold text-white flex items-center gap-2 disabled:opacity-40" style={{ background: '#ef4444' }}>
            {enviando ? <><Loader2 size={15} className="animate-spin" /> Cancelando…</> : <><Ban size={15} /> Cancelar nota</>}
          </button>
        </div>
      </div>
    </Modal>
  )
}
