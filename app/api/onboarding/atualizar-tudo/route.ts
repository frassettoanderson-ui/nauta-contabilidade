import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import pool from '@/lib/db'
import { ensureEmpresaObrigo, syncEmpresaFromLead } from '@/lib/obrigo-sync'

export const dynamic = 'force-dynamic'

// 27/11/2026 (usuário): botão "Atualizar tudo" no onboarding (casos específicos — o normal é automático pelo Obrigô).
// 1) Obrigô: cria/atualiza a empresa com o cadastro do cliente; 2) ponte do escritório (/onboarding/atualizar): CRM da Elliza com os dados do
// Obrigô e pastas do Drive (Nauta → NAUTA CONTABILIDADE, Atuan → ATUAN DIGITAL).
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const leadId = String(b.leadId || '')
  const { rows } = await pool.query(`SELECT e.slug FROM leads l LEFT JOIN empresas e ON e.id = l.empresa_id WHERE l.id = $1`, [leadId])
  if (!rows[0]) return NextResponse.json({ error: 'Cliente não encontrado' }, { status: 404 })
  const slug = String(rows[0].slug || 'nauta')
  try { await ensureEmpresaObrigo(leadId); await syncEmpresaFromLead(leadId) } catch (e) {
    return NextResponse.json({ error: `Não consegui atualizar o Obrigô: ${(e as Error).message}` }, { status: 502 })
  }
  const url = process.env.ELLIZA_PONTE_URL, chave = process.env.ELLIZA_PONTE_CHAVE
  if (!url || !chave) return NextResponse.json({ error: 'Obrigô atualizado, mas a ponte do escritório não está configurada (CRM e pastas não).' }, { status: 503 })
  const usuario = String((session.user as { name?: string; email?: string } | undefined)?.name || (session.user as { email?: string } | undefined)?.email || 'sistema')
  let r: Response
  try {
    r = await fetch(`${url}/onboarding/atualizar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Entregas-Chave': chave, 'X-Usuario': usuario },
      body: JSON.stringify({ leadId, slug }), signal: AbortSignal.timeout(120000),
    })
  } catch {
    return NextResponse.json({ error: 'Obrigô atualizado. O computador do escritório não respondeu (CRM e pastas ficaram para depois).' }, { status: 502 })
  }
  const j = await r.json().catch(() => ({})) as { ok?: boolean; msg?: string; erro?: string }
  if (!r.ok || !j.ok) return NextResponse.json({ error: j.msg || j.erro || `Falhou (HTTP ${r.status}).` }, { status: 502 })
  return NextResponse.json({ ok: true, msg: j.msg })
}
