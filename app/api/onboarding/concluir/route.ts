import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { concluirOnboarding } from '@/lib/leads'
import { syncEmpresaFromLead } from '@/lib/obrigo-sync'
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
  try {
    const l = (await pool.query(`SELECT l.interesse, e.slug FROM leads l LEFT JOIN empresas e ON e.id = l.empresa_id WHERE l.id = $1`, [leadId])).rows[0]
    if (l?.slug === 'nauta' && /abrir mei/i.test(String(l.interesse ?? ''))) {
      await syncEmpresaFromLead(leadId)   // garante a empresa (com o CNPJ) no Obrigô antes de criar o MEI
      const r = await fetch(`${(process.env.OBRIGO_API_URL || 'http://127.0.0.1:4002').replace(/\/$/, '')}/api/v1/interno/mei-from-nauta`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.SSO_GESTOROA_SECRET || '' },
        body: JSON.stringify({ nautaLeadId: leadId }),
      })
      mei = r.ok ? 'enviado ao cadastro de MEI' : `MEI não criado (${r.status})`
      if (!r.ok) console.error('[onboarding/concluir] MEI', r.status, await r.text().catch(() => ''))
    }
  } catch (e) { console.error('[onboarding/concluir] MEI', (e as Error).message); mei = 'MEI não criado' }
  return NextResponse.json({ ok: true, mei })
}
