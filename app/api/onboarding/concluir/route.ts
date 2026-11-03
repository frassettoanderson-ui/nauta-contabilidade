import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { concluirOnboarding } from '@/lib/leads'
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
  return NextResponse.json({ ok: true })
}
