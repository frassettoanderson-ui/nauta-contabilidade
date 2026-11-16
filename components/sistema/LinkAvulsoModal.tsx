'use client'

// Gerar link de cadastro avulso (Relatórios › Links de cadastro e Onboarding).
// 12/11/2026: opção "criar o quadro no Onboarding" — para o cliente que resolveu tudo pessoalmente, sem comercial.
import { useState } from 'react'
import { Loader2, Link2, Copy, Check, X, MessageCircle } from 'lucide-react'

const NECESSIDADES = ['Trocar de contador', 'Abrir minha empresa', 'Abrir MEI', 'Abrir sociedade unipessoal de advocacia', 'Deixar de ser MEI', 'BPO Financeiro', 'Atualização', 'Outro']

export default function LinkAvulsoModal({ onClose, onCriado, onboardingPadrao = true }: {
  onClose: () => void; onCriado?: () => void; onboardingPadrao?: boolean
}) {
  const [destinatario, setDestinatario] = useState('')
  const [obs, setObs] = useState('')
  const [onboarding, setOnboarding] = useState(onboardingPadrao)
  const [necessidade, setNecessidade] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [url, setUrl] = useState('')
  const [copiado, setCopiado] = useState(false)

  async function gerar() {
    if (!destinatario.trim()) { alert('Informe para quem é o link.'); return }
    // 16/11/2026 (usuário): quem escolhe o serviço é a equipe, ao gerar o link — o cliente não escolhe
    if (!necessidade) { alert('Escolha o serviço do link.'); return }
    setSalvando(true)
    try {
      const r = await fetch('/api/cadastro-links', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destinatario, observacao: obs, onboarding, necessidade: necessidade || null }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'erro')
      setUrl(d.url); onCriado?.()
    } catch (e) { alert('Gerar link: ' + (e as Error).message) }
    finally { setSalvando(false) }
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 1500) } catch { prompt('Copie o link:', url) }
  }
  const whats = () => window.open(`https://wa.me/?text=${encodeURIComponent(`Olá! Para concluirmos seu cadastro, preencha seus dados neste link: ${url}`)}`, '_blank')
  const campo = { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl p-6 text-center" style={{ background: 'var(--sys-modal)', border: '1px solid var(--sys-border-2)' }}>
        <button onClick={onClose} className="absolute top-4 right-4 text-gray-500 hover:text-white"><X size={20} /></button>
        <h2 className="text-lg font-black text-white">Link de cadastro avulso</h2>
        <p className="text-sm text-gray-500 mt-1">Mesma ficha do cliente novo, sem passar pelo comercial.</p>
        {!url ? (
          <>
            <div className="text-left mt-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-1.5">Para quem é o link</label>
                <input value={destinatario} onChange={e => setDestinatario(e.target.value)} autoFocus placeholder="Nome da pessoa ou empresa"
                  className="w-full h-11 px-3 rounded-xl text-sm text-white placeholder-gray-600 outline-none" style={campo} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-1.5">Serviço <span className="text-red-400">*</span></label>
                <select value={necessidade} onChange={e => setNecessidade(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl text-sm text-white outline-none cursor-pointer" style={campo}>
                  <option value="" disabled style={{ background: '#ffffff', color: '#1e293b' }}>Escolha o serviço…</option>
                  {NECESSIDADES.map(n => <option key={n} value={n} style={{ background: '#ffffff', color: '#1e293b' }}>{n}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-1.5">Observação (opcional)</label>
                <input value={obs} onChange={e => setObs(e.target.value)} placeholder="Ex.: atendido no escritório"
                  className="w-full h-11 px-3 rounded-xl text-sm text-white placeholder-gray-600 outline-none" style={campo} />
              </div>
              <label className="flex items-start gap-2.5 rounded-xl p-3 cursor-pointer" style={campo}>
                <input type="checkbox" checked={onboarding} onChange={e => setOnboarding(e.target.checked)} className="mt-0.5 accent-[#F47920]" />
                <span className="text-sm text-white">
                  Ao preencher, criar o quadro no Onboarding
                  <span className="block text-[11px] text-gray-500 mt-0.5">Cria o cliente (Fechado) e já põe no Onboarding, igual ao que vem do comercial.</span>
                </span>
              </label>
            </div>
            <div className="flex justify-center gap-2 mt-6">
              <button onClick={onClose} className="h-10 px-5 rounded-xl text-sm font-bold" style={{ background: '#ffb752', color: '#fff' }}>Cancelar</button>
              <button onClick={gerar} disabled={salvando} className="h-10 px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50" style={{ background: '#F47920', color: '#fff' }}>
                {salvando ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />} Gerar link
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-5 rounded-xl p-3 text-sm text-white break-all" style={campo}>{url}</div>
            {onboarding && <p className="text-[12px] text-gray-500 mt-2">Quando o cliente enviar, o quadro aparece no Onboarding.</p>}
            <div className="flex justify-center gap-2 mt-5 flex-wrap">
              <button onClick={copiar} className="h-10 px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2" style={{ background: '#69a8d9', color: '#fff' }}>
                {copiado ? <Check size={15} /> : <Copy size={15} />} {copiado ? 'Copiado' : 'Copiar link'}
              </button>
              <button onClick={whats} className="h-10 px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2" style={{ background: '#22c55e', color: '#fff' }}>
                <MessageCircle size={15} /> WhatsApp
              </button>
              <button onClick={onClose} className="h-10 px-5 rounded-xl text-sm font-bold" style={{ background: '#F47920', color: '#fff' }}>Fechar</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
