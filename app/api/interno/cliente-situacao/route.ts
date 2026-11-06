import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { encerrarCobrancasFuturas, sincronizarLead } from '@/lib/asaas'

export const dynamic = 'force-dynamic'

// Chamado pelo Obrigô (servidor, mesma VPS) quando o "Ativa?" do cadastro da empresa muda (06/11/2026, usuário):
//   POST { leadId, ativo: false } → exclui todas as cobranças para frente (assinatura + boletos ainda não vencidos)
//   POST { leadId, ativo: true }  → volta a cobrar (recria a assinatura quando entrar na janela do 1º vencimento)
// Autenticação: o mesmo segredo do SSO Nauta ↔ Obrigô, no cabeçalho X-Interno-Chave.
export async function POST(req: NextRequest) {
  const segredo = process.env.SSO_GESTOROA_SECRET
  if (!segredo || req.headers.get('x-interno-chave') !== segredo) return NextResponse.json(null, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const leadId = String(body.leadId || '')
  if (!leadId) return NextResponse.json({ error: 'leadId obrigatório' }, { status: 400 })
  try {
    if (body.ativo === false) return NextResponse.json(await encerrarCobrancasFuturas(leadId))
    if (body.ativo === true) {
      // só quem já estava na cobrança automática volta a ter assinatura
      const l = (await pool.query(`SELECT financeiro_ativo FROM leads WHERE id = $1`, [leadId])).rows[0]
      if (!l?.financeiro_ativo) return NextResponse.json({ ok: true, pulado: 'fora da cobrança automática' })
      return NextResponse.json(await sincronizarLead(leadId))
    }
    return NextResponse.json({ error: 'ativo deve ser true ou false' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
}
