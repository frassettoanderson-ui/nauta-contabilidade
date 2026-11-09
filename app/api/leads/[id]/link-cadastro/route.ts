// Link para o cliente preencher o cadastro (09/11/2026, pedido do usuário: "quando o lead tiver no comercial no
// quadro de fechado, crie um link para eu mandar para o cliente preencher as informações para gerar o contrato").
// GET  → qual contratada vai no contrato (Nauta/Atuan) + o link ainda válido, se houver
// POST → cria a ficha do cliente (se ainda não existe) e devolve o link /cadastro/<token>; reaproveita o link
//        válido para não invalidar o que já foi mandado ao cliente.
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import pool from '@/lib/db'
import { saveCliente, generateLinkToken } from '@/lib/clientes'
import { contratadaDoLead } from '@/lib/contratada'

export const dynamic = 'force-dynamic'

function baseUrl(req: NextRequest) {
  const env = process.env.NEXTAUTH_URL
  const host = req.headers.get('host')
  return (env && !env.includes('localhost'))
    ? env.replace(/\/$/, '')
    : (host && !host.includes('localhost') ? `https://${host}` : req.nextUrl.origin)
}

async function dados(leadId: string) {
  const lead = (await pool.query(`SELECT id, nome, empresa_id, contabilidade, etapa FROM leads WHERE id = $1`, [leadId])).rows[0]
  if (!lead) return null
  const cli = (await pool.query(
    `SELECT id, link_token, (link_token IS NOT NULL AND (link_token_expira IS NULL OR link_token_expira > NOW())) AS valido,
            link_token_expira FROM clientes WHERE lead_id = $1 LIMIT 1`, [leadId])).rows[0] ?? null
  return { lead, cli, contratada: await contratadaDoLead(lead) }
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const d = await dados(params.id)
  if (!d) return NextResponse.json({ error: 'Lead não encontrado' }, { status: 404 })
  return NextResponse.json({
    contratada: d.contratada,
    url: d.cli?.valido ? `${baseUrl(req)}/cadastro/${d.cli.link_token}` : null,
    expira: d.cli?.valido ? d.cli.link_token_expira : null,
  })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const d = await dados(params.id)
  if (!d) return NextResponse.json({ error: 'Lead não encontrado' }, { status: 404 })
  let clienteId = d.cli?.id as string | undefined
  if (!clienteId) clienteId = await saveCliente({ lead_id: params.id, socios: [] }, d.lead.empresa_id ?? undefined) as string
  let token = d.cli?.valido ? d.cli.link_token as string : null
  if (token) {
    // renova a validade do mesmo link
    await pool.query(`UPDATE clientes SET link_token_expira = NOW() + INTERVAL '7 days' WHERE id = $1`, [clienteId])
  } else {
    token = await generateLinkToken(clienteId)
  }
  return NextResponse.json({ contratada: d.contratada, url: `${baseUrl(req)}/cadastro/${token}` })
}
