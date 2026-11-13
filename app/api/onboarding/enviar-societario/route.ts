import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { enviarSocietarioObrigo } from '@/lib/obrigo-sync'

export const dynamic = 'force-dynamic'

// 13/11/2026: Onboarding → Societário. Cria o card na coluna "Formulário" do Kanban do Societário (Obrigô).
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const { leadId, servico, observacao } = await req.json().catch(() => ({}))
  if (!leadId) return NextResponse.json({ error: 'leadId ausente' }, { status: 400 })
  if (!['Abertura', 'Alteração', 'Baixa'].includes(String(servico))) return NextResponse.json({ error: 'Escolha Abertura, Alteração ou Baixa.' }, { status: 400 })
  const ator = String((session.user as { name?: string } | undefined)?.name || 'Onboarding')
  const r = await enviarSocietarioObrigo(String(leadId), String(servico), String(observacao || ''), ator)
  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: 502 })
  return NextResponse.json(r)
}
