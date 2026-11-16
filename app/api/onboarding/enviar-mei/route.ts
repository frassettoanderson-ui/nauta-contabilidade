import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { concluirOnboarding } from '@/lib/leads'
import { enviarParaMeiObrigo } from '@/lib/obrigo-sync'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'

// 16/11/2026 (usuário): Nauta — card de "Abrir MEI" no Kanban tem só o botão "Enviar para MEI": tira do onboarding e
// cria o MEI no cadastro de MEI do Obrigô (mesmo sem CNPJ: o MEI ainda está sendo aberto). Só gerente/administrador.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  if (!session || (role !== 'admin' && role !== 'gerente')) {
    return NextResponse.json({ error: 'Apenas o gerente pode enviar para o MEI' }, { status: 403 })
  }
  const { leadId } = await req.json().catch(() => ({}))
  if (!leadId) return NextResponse.json({ error: 'leadId faltando' }, { status: 400 })
  const l = (await pool.query(`SELECT l.interesse, e.slug FROM leads l LEFT JOIN empresas e ON e.id = l.empresa_id WHERE l.id = $1`, [leadId])).rows[0]
  if (!l) return NextResponse.json({ error: 'Cliente não encontrado' }, { status: 404 })
  if (l.slug !== 'nauta' || !/abrir mei/i.test(String(l.interesse ?? ''))) {
    return NextResponse.json({ error: 'Só para abertura de MEI da Nauta' }, { status: 422 })
  }
  await concluirOnboarding(leadId, null, null)
  const r = await enviarParaMeiObrigo(leadId)
  return NextResponse.json({ ok: r.ok, mei: r.msg }, { status: r.ok ? 200 : 502 })
}
