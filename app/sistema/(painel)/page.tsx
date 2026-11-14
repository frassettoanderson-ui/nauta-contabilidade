'use client'

import { useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'

// Dashboard do sistema = o mesmo painel de resultados usado na TV (/tv).
// O painel roda em /painel-tv.html; aqui ele é embutido e a API libera pelo login (sem token).
// Nauta (14/11/2026): não tem Dashboard próprio — o painel fica abaixo dos quadros do Onboarding,
// então a entrada do sistema leva direto para lá. Atuan segue como era.
export default function DashboardPage() {
  const { data: session } = useSession()
  const router = useRouter()
  const ehNauta = /nauta/i.test((session?.user as unknown as { empresaAtiva?: { nome?: string } | null })?.empresaAtiva?.nome ?? '')
  useEffect(() => { if (ehNauta) router.replace('/sistema/onboarding') }, [ehNauta, router])
  if (ehNauta) return null
  return (
    <div className="h-[calc(100vh-3.5rem)] lg:h-screen" style={{ background: '#070B24' }}>
      <iframe
        src="/painel-tv.html"
        title="Painel de resultados"
        className="block w-full h-full border-0"
      />
    </div>
  )
}
