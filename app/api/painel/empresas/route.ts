import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const OBRIGO_API = (process.env.OBRIGO_API_URL || 'http://127.0.0.1:4002').replace(/\/$/, '')

// Painel da Nauta (14/11/2026): só QUANTIDADE de empresas (entra e sai), sem valores — vem do Obrigô,
// que é onde está a carteira. ?lista=ativas|entradas|saidas|onboarding = empresas por trás do número.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const slug = (session?.user as { empresaAtiva?: { slug?: string } | null } | undefined)?.empresaAtiva?.slug
  if (!session || !slug) return NextResponse.json({ error: 'Faça login' }, { status: 401 })
  const secret = process.env.SSO_GESTOROA_SECRET
  if (!secret) return NextResponse.json({ error: 'Integração com o Obrigô não configurada' }, { status: 500 })
  const qs = new URLSearchParams({ escritorio: slug })
  const lista = req.nextUrl.searchParams.get('lista')
  if (lista) qs.set('lista', lista)
  try {
    const r = await fetch(`${OBRIGO_API}/api/v1/interno/painel-empresas?${qs}`, { headers: { 'x-internal-secret': secret }, cache: 'no-store' })
    const j = await r.json().catch(() => null)
    if (!r.ok || !j?.ok) return NextResponse.json({ error: j?.error?.mensagem || `Erro ${r.status}` }, { status: 502 })
    return NextResponse.json(j.data)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
