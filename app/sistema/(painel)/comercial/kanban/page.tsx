'use client'

import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Bell, Check, XCircle, FileText, MessageCircle, Pencil, ClipboardCheck, AlertCircle, Rocket, Copy } from 'lucide-react'
import { getLeads, updateLead, iniciarOnboarding, cancelarAssinatura, duplicarLead, marcarAssinaturaManual, abrirFichaObrigo, gerarLinkCadastroLead, type LeadRow } from '@/lib/api'
import { ETAPAS } from '@/lib/crm-config'
import { versiculoAleatorio, type Versiculo } from '@/lib/versiculos'
import ClassBar from '@/components/sistema/ClassBar'
import AddLeadModal from '@/components/sistema/AddLeadModal'
import LeadModal from '@/components/sistema/LeadModal'
import FecharNegociacaoModal from '@/components/sistema/FecharNegociacaoModal'
import DadosContratoModal from '@/components/sistema/DadosContratoModal'
import { useRealtime } from '@/components/sistema/useRealtime'

const ORIGEM_COR: Record<string, { bg: string; color: string }> = {
  'Site':        { bg: 'color-mix(in srgb, var(--sys-accent) 15%, transparent)',  color: 'var(--sys-accent)' },
  'WhatsApp':    { bg: 'rgba(37,211,102,0.15)',  color: '#25D366' },
  'Facebook':    { bg: 'rgba(24,119,242,0.15)',  color: '#1877F2' },
  'Instagram':   { bg: 'rgba(225,48,108,0.15)',  color: '#E1306C' },
  'Anúncio':     { bg: 'rgba(251,191,36,0.15)',  color: '#FBBF24' },
  'Google':      { bg: 'rgba(234,67,53,0.15)',   color: '#EA4335' },
  'Indicação':   { bg: 'rgba(20,184,166,0.15)',  color: '#14B8A6' },
  'Espontâneo':  { bg: 'rgba(168,85,247,0.15)',  color: '#A855F7' },
  'Outro':       { bg: 'rgba(156,163,175,0.15)', color: '#9CA3AF' },
}

function OrigemTag({ origem }: { origem: string }) {
  const cor = ORIGEM_COR[origem] ?? { bg: 'rgba(156,163,175,0.15)', color: '#9CA3AF' }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full"
      style={{ background: cor.bg, color: cor.color, border: `1px solid ${cor.color}33` }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: cor.color }} />
      {origem}
    </span>
  )
}

export default function KanbanPage() {
  const router = useRouter()
  const [linkBusy, setLinkBusy] = useState<string | null>(null)
  const [linkOk, setLinkOk] = useState<Record<string, string>>({})
  async function copiarLinkCadastro(l: LeadRow) {
    setLinkBusy(l.id)
    try {
      const r = await gerarLinkCadastroLead(l.id)
      if (r.url) await navigator.clipboard.writeText(r.url).catch(() => { prompt('Copie o link:', r.url!) })
      const quem = r.contratada === 'atuan' ? 'ATUAN' : 'NAUTA'
      setLinkOk(o => ({ ...o, [l.id]: quem }))
      setTimeout(() => setLinkOk(o => { const n = { ...o }; delete n[l.id]; return n }), 4000)
    } catch (e) { alert('Erro ao gerar o link: ' + (e instanceof Error ? e.message : '')) }
    finally { setLinkBusy(null) }
  }
  const [leads, setLeads] = useState<LeadRow[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [modalMode, setModalMode] = useState<'view' | 'edit' | 'lembrete'>('view')
  const [dragId, setDragId] = useState<string | null>(null)
  const [overCol, setOverCol] = useState<string | null>(null)
  const [fecharLead, setFecharLead] = useState<LeadRow | null>(null)
  const [dadosContrato, setDadosContrato] = useState<LeadRow | null>(null)

  // Abre a ficha do cliente no Obrigô (cria/vincula sob demanda)
  async function abrirCadastro(leadId: string) {
    try { const r = await abrirFichaObrigo(leadId); router.push(r.path) }
    catch { alert('Não foi possível abrir o cadastro no Obrigô.') }
  }

  const [versiculo, setVersiculo] = useState<Versiculo | null>(null)

  const load = () => getLeads().then(setLeads).catch(() => setLeads([]))
  useEffect(() => { load() }, [])
  useEffect(() => { setVersiculo(versiculoAleatorio()) }, [])

  // Atualização automática (não atualiza enquanto o usuário interage)
  const interagindo = !!(dragId || openId || fecharLead || adding)
  const interagindoRef = useRef(interagindo)
  interagindoRef.current = interagindo
  useEffect(() => {
    const t = setInterval(() => { if (!interagindoRef.current) getLeads().then(setLeads).catch(() => {}) }, 30000)
    return () => clearInterval(t)
  }, [])
  // Tempo real (SSE): atualiza na hora quando alguém mexe
  useRealtime(() => { if (!interagindoRef.current) getLeads().then(setLeads).catch(() => {}) })

  function moveLead(id: string, etapa: string) {
    setLeads(prev => prev ? prev.map(l => l.id === id ? { ...l, etapa } : l) : prev)
    updateLead(id, { etapa }).catch(load)
  }
  function onDrop(etapa: string) {
    setOverCol(null)
    const id = dragId; setDragId(null)
    if (!id || !leads) return
    const lead = leads.find(l => l.id === id)
    if (!lead || lead.etapa === etapa) return
    if (etapa === 'fechado') { setFecharLead(lead); return } // exige valores antes de fechar
    moveLead(id, etapa)
  }
  function abrir(id: string, mode: 'view' | 'edit' | 'lembrete') { setModalMode(mode); setOpenId(id) }

  async function handleIniciarOnboarding(l: LeadRow) {
    if (!confirm(`Iniciar o Onboarding de "${l.nome}"? Ele sai do CRM e vai para a Etapa 1 do onboarding.`)) return
    try {
      await iniciarOnboarding(l.id)
      load()
    } catch {
      alert('Não foi possível iniciar. Verifique se o interesse do lead é uma categoria válida (não pode ser "Outro").')
    }
  }

  // Assinatura manual: anexa comprovante e marca o contrato como assinado
  const fileRef = useRef<HTMLInputElement>(null)
  const manualLeadRef = useRef<string | null>(null)
  const [manualBusy, setManualBusy] = useState<string | null>(null)
  function pickManual(l: LeadRow) {
    manualLeadRef.current = l.id
    fileRef.current?.click()
  }
  async function onManualFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    const leadId = manualLeadRef.current
    if (!file || !leadId) return
    if (!confirm('Anexar este comprovante e considerar o contrato ASSINADO manualmente? Isso libera o Onboarding deste cliente.')) return
    setManualBusy(leadId)
    try {
      await marcarAssinaturaManual(leadId, file)
      load()
    } catch {
      alert('Não foi possível marcar a assinatura manual. Verifique o arquivo (PNG, JPG ou PDF, até 15MB).')
    } finally {
      setManualBusy(null)
    }
  }

  // Duplicar card: mesmo contato e negociação, na mesma coluna, com "(cópia)" no nome
  const [dupBusy, setDupBusy] = useState<string | null>(null)
  async function handleDuplicar(l: LeadRow) {
    if (!confirm(`Duplicar o card de "${l.nome}"? Será criado um card novo com os mesmos dados de contato e negociação (sem contrato e sem cadastro).`)) return
    setDupBusy(l.id)
    try { await duplicarLead(l.id); load() }
    catch { alert('Não foi possível duplicar o card.') }
    finally { setDupBusy(null) }
  }

  async function handleCancelarAssinatura(l: LeadRow) {
    if (!confirm(`Cancelar o envio do contrato de "${l.nome}"? O documento será cancelado no assinador e o link enviado ao cliente deixará de funcionar. Você poderá reenviar depois.`)) return
    try {
      await cancelarAssinatura(l.id)
      load()
    } catch {
      alert('Não foi possível cancelar. Talvez o contrato já tenha sido assinado.')
    }
  }

  const pend = (l: LeadRow) => Number(l.lembretes_pendentes ?? 0) > 0
  const waLink = (tel: string) => `https://wa.me/55${(tel || '').replace(/\D/g, '')}`

  function AcaoBtn({ title, onClick, children, color = '#9ca3af' }: { title: string; onClick: () => void; children: React.ReactNode; color?: string }) {
    return (
      <button title={title} onClick={e => { e.stopPropagation(); onClick() }}
        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-white/10" style={{ color }}>
        {children}
      </button>
    )
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6 min-h-[3.5rem]">
        {versiculo && (
          <>
            <h1 className="text-xl lg:text-2xl font-black text-white leading-snug" style={{ letterSpacing: '-0.02em' }}>
              &ldquo;{versiculo.texto}&rdquo;
            </h1>
            <p className="text-[color:var(--sys-accent)] text-sm font-semibold mt-1">{versiculo.ref}</p>
          </>
        )}
      </div>

      {leads === null ? (
        <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[color:var(--sys-accent)]" /></div>
      ) : (
        <div className="flex gap-5 overflow-x-auto pb-4">
          {ETAPAS.map(col => {
            const cards = leads
              .filter(l => (l.etapa || 'novo') === col.id)
              .sort((a, b) => (b.classificacao ?? 0) - (a.classificacao ?? 0) || new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime())
            const isOver = overCol === col.id
            return (
              <div key={col.id}
                onDragOver={e => { e.preventDefault(); setOverCol(col.id) }}
                onDragLeave={() => setOverCol(c => c === col.id ? null : c)}
                onDrop={() => onDrop(col.id)}
                className="w-80 shrink-0">
                <div className="flex items-center gap-2 mb-3 px-1">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: col.color }} />
                  <h2 className="text-sm font-bold text-white">{col.label}</h2>
                  <span className="text-xs text-gray-500 ml-auto">{cards.length}</span>
                </div>
                <div className="space-y-2.5 rounded-2xl p-2.5 min-h-[62vh] transition-colors duration-200"
                  style={{ background: isOver ? 'color-mix(in srgb, var(--sys-accent) 7.0%, transparent)' : 'rgba(255,255,255,0.02)', border: `1px solid ${isOver ? 'color-mix(in srgb, var(--sys-accent) 35%, transparent)' : 'var(--sys-surface-4)'}` }}>
                  {cards.map(l => {
                    const dragging = dragId === l.id
                    const fechado = col.id === 'fechado'
                    const temPend = pend(l)
                    const emChamas = (l.classificacao ?? 0) >= 5 && !dragging
                    return (
                      <div key={l.id}
                        draggable={!fechado}
                        onDragStart={e => {
                          if (fechado) { e.preventDefault(); return }
                          e.dataTransfer.effectAllowed = 'move'
                          try { e.dataTransfer.setDragImage(e.currentTarget, 24, 24) } catch {}
                          setDragId(l.id)
                        }}
                        onDragEnd={() => { setDragId(null); setOverCol(null) }}
                        onClick={() => abrir(l.id, 'view')}
                        className={`relative rounded-lg p-4 pt-5 cursor-pointer${emChamas ? ' card-flame' : ''}`}
                        style={{
                          background: temPend ? '#fff7ed' : 'var(--sys-surface)',
                          border: `1px solid ${temPend ? 'rgba(245,158,11,0.55)' : dragging ? 'color-mix(in srgb, var(--sys-accent) 50%, transparent)' : 'var(--sys-border)'}`,
                          borderLeft: temPend ? '3px solid #f59e0b' : undefined,
                          transform: dragging ? 'scale(1.04) rotate(-1.5deg)' : 'scale(1)',
                          boxShadow: dragging
                            ? '0 18px 40px rgba(14,34,64,0.22), 0 0 0 1px color-mix(in srgb, var(--sys-accent) 30%, transparent)'
                            : emChamas
                            ? undefined
                            : '0 1px 3px rgba(14,34,64,0.12), 0 1px 2px rgba(14,34,64,0.08)',
                          transition: 'transform 0.18s cubic-bezier(0.16,1,0.3,1), box-shadow 0.18s ease, border-color 0.18s ease',
                        }}>
                        {/* Fita adesiva (post-it) */}
                        <span className="absolute -top-2 left-1/2 w-14 h-4 rounded-[2px] pointer-events-none"
                          style={{
                            background: 'linear-gradient(180deg, rgba(255,255,255,0.14), var(--sys-surface-3))',
                            border: '1px solid var(--sys-border-2)',
                            transform: 'translateX(-50%) rotate(-2.5deg)',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                          }} />

                        {/* Duplicar (canto superior direito) */}
                        <button title="Duplicar card" draggable={false}
                          onClick={e => { e.stopPropagation(); handleDuplicar(l) }}
                          className="absolute top-2 right-2 z-10 w-7 h-7 rounded-md flex items-center justify-center transition-colors hover:brightness-95"
                          style={{ border: '1px solid #cbd5e1', color: '#0e2240', background: '#ffffff', boxShadow: '0 1px 2px rgba(14,34,64,0.12)' }}>
                          {dupBusy === l.id ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                        </button>
                        {/* Topo: tag origem + alerta */}
                        <div className="flex items-center justify-between gap-2 mb-1.5 min-h-[18px]">
                          {l.origem ? <OrigemTag origem={l.origem} /> : <span />}
                          {temPend && (
                            <span className="shrink-0 mr-6 flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full animate-pulse" style={{ background: '#f59e0b', color: '#1a1830' }}>
                              <Bell size={10} /> hoje
                            </span>
                          )}
                        </div>

                        <p className="text-white text-base font-bold leading-tight truncate">{l.nome}</p>
                        {l.interesse && <p className="text-[color:var(--sys-accent)] text-xs mt-1 truncate">{l.interesse}</p>}
                        <div className="mt-3"><ClassBar value={l.classificacao ?? 0} size="md" /></div>

                        {/* Ações rápidas */}
                        <div className="flex items-center gap-1.5 mt-3.5 pt-3 border-t" style={{ borderColor: 'var(--sys-surface-4)' }}>
                          <a title="WhatsApp" href={waLink(l.whatsapp)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                            className="w-10 h-10 rounded-xl flex items-center justify-center transition-colors hover:bg-green-500/15" style={{ color: '#25D366' }}>
                            <MessageCircle size={19} />
                          </a>
                          <AcaoBtn title="Editar" onClick={() => abrir(l.id, 'edit')}><Pencil size={18} /></AcaoBtn>
                          <AcaoBtn title="Cadastro completo (Obrigô)" onClick={() => abrirCadastro(l.id)} color="#22c55e"><ClipboardCheck size={19} /></AcaoBtn>
                          <AcaoBtn title="Cadastrar lembrete" onClick={() => abrir(l.id, 'lembrete')} color="#f59e0b"><Bell size={18} /></AcaoBtn>
                        </div>

                        {/* Em negociação */}
                        {col.id === 'negociacao' && (
                          <div className="flex gap-2 mt-3" onClick={e => e.stopPropagation()}>
                            <button onClick={() => setFecharLead(l)} className="flex-1 flex items-center justify-center gap-1 h-8 rounded-lg text-xs font-bold text-white" style={{ background: '#22c55e' }}><Check size={13} /> Fechado</button>
                            <button onClick={() => moveLead(l.id, 'perdido')} className="flex-1 flex items-center justify-center gap-1 h-8 rounded-lg text-xs font-bold text-white" style={{ background: '#ef4444' }}><XCircle size={13} /> Perdido</button>
                          </div>
                        )}

                        {/* Fechado: gerar contrato / cadastro incompleto */}
                        {fechado && (
                          <div className="mt-3" onClick={e => e.stopPropagation()}>
                            {l.valor_honorario != null && (
                              <p className="text-[11px] text-gray-400 mb-2">
                                Honorário: <span className="text-[#22c55e] font-bold">R$ {Number(l.valor_honorario).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>/mês
                                {Number(l.valor_abertura) > 0 && <> · Abertura: <span className="text-[#22c55e] font-bold">R$ {Number(l.valor_abertura).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span></>}
                              </p>
                            )}
                            {l.negociacao_obs && (
                              <p className="text-[11px] text-gray-500 mb-2 whitespace-pre-wrap border-l-2 border-[color:var(--sys-accent)]/50 pl-2">{String(l.negociacao_obs)}</p>
                            )}
                            <button onClick={() => setFecharLead(l)}
                              className="inline-flex items-center gap-1 mb-2 text-[11px] font-bold text-gray-500 hover:text-[color:var(--sys-accent)]">
                              <Pencil size={11} /> Editar honorário / abertura / observação
                            </button>
                            {l.cadastro_completo ? (
                              l.contrato_autentique_status === 'assinado' ? (
                                <button onClick={() => handleIniciarOnboarding(l)}
                                  className="w-full flex items-center justify-center gap-1.5 h-9 rounded-lg text-xs font-bold text-white onb-start-btn"
                                  style={{ background: 'linear-gradient(135deg, var(--sys-accent), #6355e0)' }}>
                                  <Rocket size={14} /> Iniciar Onboarding
                                </button>
                              ) : (
                                <>
                                  <button onClick={() => abrir(l.id, 'view')}
                                    className="w-full flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-bold text-white"
                                    style={{ background: l.contrato_autentique_status === 'pendente' ? 'rgba(251,191,36,0.2)' : l.contrato_status ? 'linear-gradient(135deg, #7c6fff, #6355e0)' : 'linear-gradient(135deg, #22c55e, #16a34a)' }}>
                                    {l.contrato_autentique_status === 'pendente' ? <><Loader2 size={13} className="animate-spin" /> Aguardando assinatura</> : l.contrato_status ? <><FileText size={13} /> Enviar para assinatura</> : <><FileText size={13} /> Gerar contrato</>}
                                  </button>
                                  {l.contrato_autentique_status === 'pendente' && (
                                    <button onClick={() => handleCancelarAssinatura(l)}
                                      className="w-full flex items-center justify-center gap-1 mt-1.5 text-[11px] font-bold text-red-400 hover:text-red-300">
                                      <XCircle size={12} /> Cancelar envio
                                    </button>
                                  )}
                                  {l.contrato_status && (
                                    <button onClick={() => pickManual(l)} disabled={manualBusy === l.id}
                                      className="w-full flex items-center justify-center gap-1 mt-1.5 text-[11px] font-bold text-gray-500 hover:text-[color:var(--sys-accent)] disabled:opacity-60">
                                      {manualBusy === l.id ? <Loader2 size={12} className="animate-spin" /> : <ClipboardCheck size={12} />} Marcar assinatura manual (anexar comprovante)
                                    </button>
                                  )}
                                </>
                              )
                            ) : (
                              <>
                                <button onClick={() => setDadosContrato(l)}
                                  className="w-full flex items-center justify-center gap-1.5 h-9 rounded-lg text-xs font-bold text-white"
                                  style={{ background: 'linear-gradient(135deg, var(--sys-accent), #6355e0)' }}>
                                  <FileText size={13} /> Preencher dados do contrato
                                </button>
                                <button onClick={() => copiarLinkCadastro(l)} disabled={linkBusy === l.id}
                                  className="w-full flex items-center justify-center gap-1.5 h-8 mt-1.5 rounded-lg text-xs font-bold text-white disabled:opacity-70"
                                  style={{ background: '#25D366' }}>
                                  {linkBusy === l.id ? <Loader2 size={13} className="animate-spin" />
                                    : linkOk[l.id] ? <><Check size={13} /> Link copiado · contrato {linkOk[l.id]}</>
                                    : <><Copy size={13} /> Link para o cliente preencher</>}
                                </button>
                                <button onClick={() => abrirCadastro(l.id)}
                                  className="w-full flex items-center justify-center gap-1 mt-1.5 text-[11px] font-bold text-gray-500 hover:text-[color:var(--sys-accent)]">
                                  <AlertCircle size={11} /> Abrir cadastro completo
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {cards.length === 0 && <p className="text-gray-700 text-xs text-center py-8">Arraste leads para cá</p>}
                </div>
              </div>
            )
          })}

          {/* Coluna estreita: adicionar lead */}
          <div className="w-44 shrink-0">
            <div className="flex items-center gap-2 mb-3 px-1 h-[18px]" />
            <button onClick={() => setAdding(true)}
              className="w-full min-h-[62vh] rounded-2xl flex flex-col items-center justify-center gap-3 text-sm font-bold transition-all hover:bg-[color-mix(in srgb, var(--sys-accent) 5%, transparent)]"
              style={{ border: '2px dashed var(--sys-border-2)', color: 'var(--sys-accent)', background: 'transparent' }}>
              <span className="w-12 h-12 rounded-full flex items-center justify-center" style={{ background: 'linear-gradient(135deg, var(--sys-accent), var(--sys-accent-2))', boxShadow: '0 4px 16px color-mix(in srgb, var(--sys-accent) 25%, transparent)' }}>
                <Plus size={22} className="text-white" />
              </span>
              Adicionar lead
            </button>
          </div>
        </div>
      )}

      <input ref={fileRef} type="file" accept="image/png,image/jpeg,application/pdf" className="hidden" onChange={onManualFile} />
      {adding && <AddLeadModal onClose={() => setAdding(false)} onCreated={() => load()} />}
      {openId && <LeadModal leadId={openId} mode={modalMode} onClose={() => setOpenId(null)} onChanged={load} />}
      {fecharLead && <FecharNegociacaoModal lead={fecharLead} onClose={() => setFecharLead(null)} onConfirmed={load} />}
      {dadosContrato && <DadosContratoModal lead={dadosContrato} onClose={() => setDadosContrato(null)} onSaved={load} />}
    </div>
  )
}
