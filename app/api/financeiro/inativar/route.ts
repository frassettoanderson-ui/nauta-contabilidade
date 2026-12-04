import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import pool from '@/lib/db'
import { empresaAtivaId } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

const OBRIGO_API = (process.env.OBRIGO_API_URL || 'http://127.0.0.1:4002').replace(/\/$/, '')

// 04/12/2026 (usuário): "crie o botão de inativar no financeiro, ao lado de cada empresa. eu clicando é pra inativar em tudo."
// Chama o Obrigô (mesma função do botão Inativar da lista de Empresas): Obrigô inativo, demandas pendentes
// dispensadas, cliente inativo no ERP com as cobranças para frente encerradas, fora do onboarding e,
// pelo robô do PC (5 min), fora do CRM da Elliza.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const tenant = await empresaAtivaId()
  if (!tenant) return NextResponse.json({ error: 'Sem empresa ativa' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const clienteId = String(body.clienteId ?? '').trim()
  if (!clienteId) return NextResponse.json({ error: 'Cliente não informado' }, { status: 400 })
  const { rows } = await pool.query('SELECT id FROM clientes WHERE id = $1 AND empresa_id = $2', [clienteId, tenant])
  if (!rows.length) return NextResponse.json({ error: 'Cliente não encontrado' }, { status: 404 })
  const secret = process.env.SSO_GESTOROA_SECRET
  if (!secret) return NextResponse.json({ error: 'Integração com o Obrigô não configurada' }, { status: 500 })
  const usuario = (session.user as { name?: string | null; email?: string | null } | undefined)?.name || ''
  // 04/12/2026 (usuário): "e tbm ativar de novo" — { reativar: true } chama o Reativar do Obrigô
  const rota = body.reativar === true ? 'reativar-from-nauta' : 'inativar-from-nauta'
  const r = await fetch(`${OBRIGO_API}/api/v1/interno/${rota}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
    body: JSON.stringify({ nautaClienteId: clienteId, usuario, observacao: String(body.observacao ?? '') }),
  }).catch(() => null)
  const j = r ? await r.json().catch(() => null) : null
  if (!r || !r.ok) return NextResponse.json({ error: j?.error?.message || j?.message || (body.reativar === true ? 'Não foi possível reativar no Obrigô' : 'Não foi possível inativar no Obrigô') }, { status: 502 })
  return NextResponse.json({ ok: true, ...(j?.data ?? {}) })
}
