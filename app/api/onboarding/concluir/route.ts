import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { concluirOnboarding } from '@/lib/leads'
import { enviarParaMeiObrigo } from '@/lib/obrigo-sync'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  if (!session || (role !== 'admin' && role !== 'gerente')) {
    return NextResponse.json({ error: 'Apenas o gerente pode concluir' }, { status: 403 })
  }
  const { leadId, valor, vencimento } = await req.json()
  if (!leadId) return NextResponse.json({ error: 'leadId faltando' }, { status: 400 })
  // Regra: sem CNPJ a empresa continua em onboarding (não vai para Empresas nem Alvarás)
  const { rows } = await pool.query(`SELECT emp_cnpj FROM clientes WHERE lead_id = $1 ORDER BY criado_em DESC LIMIT 1`, [leadId])
  if (String(rows[0]?.emp_cnpj ?? '').replace(/\D/g, '').length !== 14) {
    return NextResponse.json({ error: 'Empresa sem CNPJ: informe o CNPJ no cadastro antes de concluir o onboarding.' }, { status: 422 })
  }
  await concluirOnboarding(leadId, valor ?? null, vencimento ?? null)
  // 16/11/2026 (usuário): na Nauta, abertura de MEI concluída entra no cadastro de MEI do Obrigô (módulo MEI), junto com os outros
  let mei: string | null = null
  const l = (await pool.query(`SELECT l.interesse, e.slug FROM leads l LEFT JOIN empresas e ON e.id = l.empresa_id WHERE l.id = $1`, [leadId])).rows[0]
  if (l?.slug === 'nauta' && /abrir mei/i.test(String(l.interesse ?? ''))) mei = (await enviarParaMeiObrigo(leadId)).msg
  return NextResponse.json({ ok: true, mei })
}
