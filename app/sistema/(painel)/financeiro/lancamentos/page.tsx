'use client'

// 24/11/2026 (usuário, Nauta): Lançar Entrada, Lançar Despesa, Despesas Fixas e Contas a Pagar viraram
// UMA opção — "Lançamentos" — tudo na mesma janela, em abas. São as mesmas telas de antes.
import { Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { ArrowDownCircle, ArrowUpCircle, Repeat, Receipt } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { effectivePerms, podeVer } from '@/lib/menu-perms'
import LancarEntradaPage from '../lancar-entrada/page'
import LancarDespesaPage from '../lancar-despesa/page'
import DespesasFixasPage from '../despesas-fixas/page'
import ContasAPagarPage from '../contas-a-pagar/page'

const ABAS = [
  { id: 'entrada', label: 'Lançar Entrada', icon: ArrowDownCircle, href: '/sistema/financeiro/lancar-entrada', C: LancarEntradaPage },
  { id: 'despesa', label: 'Lançar Despesa', icon: ArrowUpCircle, href: '/sistema/financeiro/lancar-despesa', C: LancarDespesaPage },
  { id: 'fixas', label: 'Despesas Fixas', icon: Repeat, href: '/sistema/financeiro/despesas-fixas', C: DespesasFixasPage },
  { id: 'pagar', label: 'Contas a Pagar', icon: Receipt, href: '/sistema/financeiro/contas-a-pagar', C: ContasAPagarPage },
]

function LancamentosPageInner() {
  const params = useSearchParams()
  const router = useRouter()
  const { data: session } = useSession()
  const su = session?.user as unknown as { role?: string; menuPerms?: string[] | null } | undefined
  const perms = effectivePerms(su?.role ?? '', su?.menuPerms ?? null)
  const abas = ABAS.filter(a => podeVer(perms, a.href))
  const atual = abas.find(a => a.id === params.get('aba')) ?? abas[0]
  if (!atual) return <div className="p-8 text-gray-500 text-sm">Sem acesso aos lançamentos.</div>
  const Conteudo = atual.C
  return (
    <div>
      <div className="px-6 lg:px-8 pt-6 lg:pt-8 flex flex-wrap gap-1.5">
        {abas.map(a => {
          const on = a.id === atual.id
          const Icon = a.icon
          return (
            <button key={a.id} onClick={() => router.replace(`/sistema/financeiro/lancamentos?aba=${a.id}`)}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl text-sm font-semibold transition-colors"
              style={on
                ? { background: 'color-mix(in srgb, var(--sys-accent) 16%, transparent)', border: '1px solid var(--sys-accent)', color: 'var(--sys-accent)' }
                : { background: 'var(--sys-surface)', border: '1px solid var(--sys-border)', color: '#9ca3af' }}>
              <Icon size={15} /> {a.label}
            </button>
          )
        })}
      </div>
      <Conteudo key={atual.id} />
    </div>
  )
}

export default function LancamentosPage() {
  return <Suspense fallback={null}><LancamentosPageInner /></Suspense>
}
