import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'

// 23/11/2026 (usuário): onboarding da Nauta — botão "Avisar Erviton" (23/11: era Guilherme). GET devolve os dados do novo cliente já preenchidos
// (empresa, empresário, CNPJ, telefone, e-mail, honorário e vencimento no dia 10 do mês seguinte); o usuário confere/edita e o POST
// manda a mensagem para o WhatsApp do Erviton (6438) pela ponte do escritório (rota /aviso/guilherme: destino fixo, sem fila de ok).

const FIXO_NAUTA = '4832558395'
const dig = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const fmtCnpj = (d: string) => (d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d)
function fmtTel(t: unknown) {
  let d = dig(t)
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2)
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return String(t ?? '').trim()
}
function brl(v: unknown) {
  const n = Number(String(v ?? '').replace(',', '.'))
  return n > 0 ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''
}
function venc10MesSeguinte() {
  const hoje = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
  const a = hoje.getMonth() === 11 ? hoje.getFullYear() + 1 : hoje.getFullYear()
  const m = hoje.getMonth() === 11 ? 1 : hoje.getMonth() + 2
  return `10/${String(m).padStart(2, '0')}/${a}`
}

async function autorizado() {
  const s = await getServerSession(authOptions)
  return !!s
}

async function dadosDoLead(leadId: string) {
  const { rows } = await pool.query(
    `SELECT l.nome, l.whatsapp, l.email, l.valor_honorario, e.slug,
            c.emp_nome, c.emp_fantasia, c.emp_cnpj, c.cli_nome_completo, c.emp_telefone, c.emp_email
       FROM leads l LEFT JOIN empresas e ON e.id = l.empresa_id
       LEFT JOIN LATERAL (SELECT * FROM clientes c WHERE c.lead_id = l.id ORDER BY c.criado_em DESC LIMIT 1) c ON true
      WHERE l.id = $1`, [leadId])
  return rows[0] as Record<string, unknown> | undefined
}

export async function GET(req: NextRequest) {
  if (!(await autorizado())) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const leadId = req.nextUrl.searchParams.get('leadId') || ''
  const d = await dadosDoLead(leadId)
  if (!d) return NextResponse.json({ error: 'Cliente não encontrado' }, { status: 404 })
  if (d.slug !== 'nauta') return NextResponse.json({ error: 'Só para clientes da Nauta' }, { status: 422 })
  const empresa = String(d.emp_nome || d.emp_fantasia || d.nome || '').trim()
  let empresario = String(d.cli_nome_completo || '').trim()
  if (!empresario || empresario === empresa) empresario = String(d.nome || '').trim() !== empresa ? String(d.nome || '').trim() : ''
  if (!empresario && /^[\d.\s]+\S/.test(empresa)) empresario = empresa.replace(/^[\d.\s]+/, '').trim() // empresa individual
  const fones = [d.whatsapp, d.emp_telefone].map(dig).filter(x => x.length >= 10 && !x.endsWith(FIXO_NAUTA))
  return NextResponse.json({
    empresa,
    empresario,
    cnpj: fmtCnpj(dig(d.emp_cnpj)),
    telefone: fones[0] ? fmtTel(fones[0]) : '',
    email: String(d.emp_email || d.email || '').trim(),
    honorario: brl(d.valor_honorario),
    vencimento: venc10MesSeguinte(),
  })
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const leadId = String(b.leadId || '')
  const d = await dadosDoLead(leadId)
  if (!d) return NextResponse.json({ error: 'Cliente não encontrado' }, { status: 404 })
  if (d.slug !== 'nauta') return NextResponse.json({ error: 'Só para clientes da Nauta' }, { status: 422 })
  const v = (k: string) => String(b[k] ?? '').trim().slice(0, 200)
  if (!v('empresa')) return NextResponse.json({ error: 'Informe o nome da empresa.' }, { status: 400 })
  const texto = [
    String.fromCodePoint(0x1f195) + ' *Novo cliente da Nauta*', '', // 23/11: emoji pelo código (o compilador escapava o 🆕 literal)
    `*Empresa:* ${v('empresa')}`,
    `*Empresário:* ${v('empresario') || 'não informado'}`,
    `*CNPJ:* ${v('cnpj') || 'não informado'}`,
    `*Telefone:* ${v('telefone') || 'não informado'}`,
    `*E-mail:* ${v('email') || 'não informado'}`,
    `*Honorário:* ${v('honorario') || 'não informado'}`,
    `*Vencimento:* ${v('vencimento') || venc10MesSeguinte()}`,
  ].join('\n')
  const url = process.env.ELLIZA_PONTE_URL, chave = process.env.ELLIZA_PONTE_CHAVE
  if (!url || !chave) return NextResponse.json({ error: 'Ponte do WhatsApp não configurada.' }, { status: 503 })
  const usuario = String((session.user as { email?: string; name?: string } | undefined)?.name || (session.user as { email?: string } | undefined)?.email || 'sistema')
  let r: Response
  try {
    r = await fetch(`${url}/aviso/novo-cliente`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Entregas-Chave': chave, 'X-Usuario': usuario },
      body: JSON.stringify({ texto }), signal: AbortSignal.timeout(60000),
    })
  } catch {
    return NextResponse.json({ error: 'O computador do escritório não respondeu (desligado ou sem internet).' }, { status: 502 })
  }
  const j = await r.json().catch(() => ({})) as { ok?: boolean; erro?: string }
  if (!r.ok || !j.ok) return NextResponse.json({ error: j.erro || `Não consegui enviar (HTTP ${r.status}).` }, { status: 502 })
  return NextResponse.json({ ok: true })
}
