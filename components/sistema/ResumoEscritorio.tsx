'use client'

// Resumo do escritório (14/11/2026) — os números do Dashboard/TV (/api/painel/dados, escritório ativo),
// desenhados no visual das telas do sistema (cartões brancos, borda slate, laranja da marca), para ficar
// abaixo dos quadros do Onboarding da Nauta como parte da mesma tela (antes era o painel da TV embutido).
import { useEffect, useState } from 'react'
import { Users, UserMinus, AlertTriangle, Sparkles, Target, TrendingUp, Loader2 } from 'lucide-react'

interface Dados {
  clientesAtivos: number; cnpjsAtivos?: number; cnpjsPerdidos: number; clientesPerdidos: number
  clientesAtraso: number; valorEmAberto: number
  faturamentoRealizado: number; faturamentoEsperado: number; faturamentoProjecao: number
  faturamentoMesAnterior: number; faturamentoMesSeguinte: number; faturamentoNovosClientes: number
  clientesNovos: number; clientesNovosProjecao: number; metaClientes: number
  meses: string[]; serieRealizado: number[]; serieEsperado: number[]; mesAtualIdx: number
  labels: { anterior: string; atual: string; seguinte: string }
}

const n = (v: number) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 })
const brl = (v: number) => 'R$ ' + n(v)
const curto = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: v >= 10000 ? 0 : 1 })}k` : n(v))

const CARD = 'rounded-2xl border border-slate-200 bg-white shadow-sm'

function Kpi({ icone: I, cor, titulo, valor, sub }: { icone: typeof Users; cor: string; titulo: string; valor: string; sub?: string }) {
  return (
    <div className={`${CARD} p-4`}>
      <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
        <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: `${cor}1a`, color: cor }}><I size={15} /></span>
        {titulo}
      </div>
      <div className="mt-2 text-[26px] font-black leading-none text-slate-800">{valor}</div>
      {sub && <div className="mt-1.5 text-[12px] text-slate-500">{sub}</div>}
    </div>
  )
}

function Meta({ icone: I, titulo, feito, alvo, projecao, fmt, semAlvo }: {
  icone: typeof Users; titulo: string; feito: number; alvo: number; projecao: number; fmt: (v: number) => string; semAlvo: string
}) {
  const pct = alvo > 0 ? Math.min(100, (feito / alvo) * 100) : 0
  return (
    <div className={`${CARD} p-5`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-bold text-slate-700"><I size={16} className="text-[color:var(--sys-accent)]" /> {titulo}</div>
        <span className="text-[13px] font-black text-[color:var(--sys-accent)]">{alvo > 0 ? `${Math.round(pct)}%` : '—'}</span>
      </div>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, #F47920, #FB923C)' }} />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div><div className="text-[11px] text-slate-500">Realizado</div><div className="text-[15px] font-bold text-slate-800">{fmt(feito)}</div></div>
        <div><div className="text-[11px] text-slate-500">Meta</div><div className="text-[15px] font-bold text-slate-800">{alvo > 0 ? fmt(alvo) : '—'}</div></div>
        <div><div className="text-[11px] text-slate-500">Projeção</div><div className="text-[15px] font-bold text-slate-800">{fmt(projecao)}</div></div>
      </div>
      {alvo <= 0 && <div className="mt-2 text-center text-[11px] text-slate-400">{semAlvo}</div>}
    </div>
  )
}

function Grafico({ d }: { d: Dados }) {
  const real = d.serieRealizado ?? [], esp = d.serieEsperado ?? []
  const max = Math.max(1, ...real, ...esp)
  const cur = Number.isInteger(d.mesAtualIdx) ? d.mesAtualIdx : real.length - 1
  return (
    <div className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-bold text-slate-700"><TrendingUp size={16} className="text-[color:var(--sys-accent)]" /> Faturamento realizado × esperado</div>
        <div className="flex items-center gap-4 text-[12px] text-slate-500">
          <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: '#F47920' }} /> Realizado</span>
          <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" /> Esperado</span>
        </div>
      </div>
      <div className="mt-4 flex h-48 items-end gap-2">
        {(d.meses ?? []).map((m, i) => (
          <div key={m + i} className="flex h-full flex-1 flex-col items-center justify-end">
            <div className="flex h-full w-full items-end justify-center gap-[3px]">
              <div className="w-[38%] rounded-t-md" title={`Realizado ${brl(real[i])}`}
                style={{ height: `${(real[i] / max) * 100}%`, minHeight: real[i] > 0 ? 3 : 0, background: i === cur ? '#F47920' : '#FDBA74' }} />
              <div className="w-[38%] rounded-t-md" title={`Esperado ${brl(esp[i])}`}
                style={{ height: `${(esp[i] / max) * 100}%`, minHeight: esp[i] > 0 ? 3 : 0, background: i === cur ? '#94a3b8' : '#e2e8f0' }} />
            </div>
            <div className={`mt-1.5 text-[11px] uppercase ${i === cur ? 'font-bold text-slate-800' : 'text-slate-400'}`}>{m}</div>
            <div className="text-[10px] text-slate-400">{real[i] > 0 ? curto(real[i]) : ''}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
        <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">{d.labels?.anterior}: <b className="text-slate-800">{brl(d.faturamentoMesAnterior)}</b></span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">{d.labels?.seguinte} (esperado): <b className="text-slate-800">{brl(d.faturamentoMesSeguinte)}</b></span>
      </div>
    </div>
  )
}

export default function ResumoEscritorio() {
  const [d, setD] = useState<Dados | null>(null)
  const [erro, setErro] = useState(false)
  useEffect(() => {
    let vivo = true
    const carregar = () => fetch('/api/painel/dados', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(j => { if (vivo) { setD(j); setErro(false) } })
      .catch(() => { if (vivo) setErro(true) })
    carregar()
    const t = setInterval(carregar, 5 * 60000)
    return () => { vivo = false; clearInterval(t) }
  }, [])

  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between gap-3 border-t border-slate-200 pt-6">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-black text-slate-800" style={{ letterSpacing: '-0.02em' }}>
            <TrendingUp size={20} className="text-[color:var(--sys-accent)]" /> Resumo do escritório
          </h2>
          <p className="text-sm text-slate-500">Clientes, metas e faturamento do mês{d?.labels?.atual ? ` (${d.labels.atual})` : ''}.</p>
        </div>
      </div>

      {!d ? (
        <div className={`${CARD} flex justify-center py-10 text-sm text-slate-400`}>
          {erro ? 'Não consegui carregar o resumo agora.' : <Loader2 size={20} className="animate-spin text-[color:var(--sys-accent)]" />}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {(() => {
              const liq = Number(d.clientesNovos || 0) - Number(d.clientesPerdidos || 0)
              return <Kpi icone={Users} cor="#F47920" titulo="Clientes ativos" valor={n(d.cnpjsAtivos ?? d.clientesAtivos)}
                sub={`${liq >= 0 ? '+' : ''}${n(liq)} no mês (${n(d.clientesNovos)} novos)`} />
            })()}
            <Kpi icone={UserMinus} cor="#64748b" titulo="Perdidos no mês" valor={n(d.cnpjsPerdidos)} sub="CNPJs que saíram" />
            <Kpi icone={AlertTriangle} cor="#ef4444" titulo="Em atraso" valor={brl(d.valorEmAberto)} sub={`${n(d.clientesAtraso)} cliente(s) em aberto`} />
            <Kpi icone={Sparkles} cor="#22c55e" titulo="Novos clientes" valor={brl(d.faturamentoNovosClientes)} sub="em honorários no mês" />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Meta icone={Target} titulo="Meta de clientes" feito={d.clientesNovos} alvo={d.metaClientes} projecao={d.clientesNovosProjecao} fmt={n}
              semAlvo="Cadastre a meta em Comercial › Cadastrar meta" />
            <Meta icone={TrendingUp} titulo="Meta de faturamento" feito={d.faturamentoRealizado} alvo={d.faturamentoEsperado} projecao={d.faturamentoProjecao} fmt={brl}
              semAlvo="Sem honorários cadastrados para este mês" />
          </div>
          <Grafico d={d} />
        </div>
      )}
    </section>
  )
}
