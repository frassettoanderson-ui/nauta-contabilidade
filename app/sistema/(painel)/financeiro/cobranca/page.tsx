'use client'

// 24/11/2026 (usuário, Nauta): "Metas e comissões" passou a ser uma opção DENTRO de Cobrança.
// A tela de Cobrança em si é a mesma de antes (CobrancaConteudo); na Atuan nada muda.
import { Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { AlertTriangle, Target } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { effectivePerms, podeVer } from '@/lib/menu-perms'
import CobrancaConteudo from './CobrancaConteudo'
import MetasComissoesPage from '../metas-comissoes/page'

function CobrancaPageInner() {
  const params = useSearchParams()
  const router = useRouter()
  const { data: session } = useSession()
  const su = session?.user as unknown as { role?: string; menuPerms?: string[] | null; empresaAtiva?: { nome?: string } | null } | undefined
  const perms = effectivePerms(su?.role ?? '', su?.menuPerms ?? null)
  const nauta = /nauta/i.test(su?.empresaAtiva?.nome ?? '')
  const temMetas = nauta && podeVer(perms, '/sistema/financeiro/metas-comissoes')
  if (!temMetas) return <CobrancaConteudo />
  const secao = params.get('secao') === 'metas' ? 'metas' : 'cobranca'
  const abas = [
    { id: 'cobranca', label: 'Cobrança', icon: AlertTriangle },
    { id: 'metas', label: 'Metas e comissões', icon: Target },
  ]
  return (
    <div>
      <div className="px-6 lg:px-8 pt-6 lg:pt-8 flex flex-wrap gap-1.5">
        {abas.map(a => {
          const on = a.id === secao
          const Icon = a.icon
          return (
            <button key={a.id} onClick={() => router.replace(a.id === 'metas' ? '/sistema/financeiro/cobranca?secao=metas' : '/sistema/financeiro/cobranca')}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl text-sm font-semibold transition-colors"
              style={on
                ? { background: 'color-mix(in srgb, var(--sys-accent) 16%, transparent)', border: '1px solid var(--sys-accent)', color: 'var(--sys-accent)' }
                : { background: 'var(--sys-surface)', border: '1px solid var(--sys-border)', color: '#9ca3af' }}>
              <Icon size={15} /> {a.label}
            </button>
          )
        })}
      </div>
      {secao === 'metas' ? <MetasComissoesPage /> : <CobrancaConteudo />}
    </div>
  )
}

export default function CobrancaPage() {
  return <Suspense fallback={null}><CobrancaPageInner /></Suspense>
}
