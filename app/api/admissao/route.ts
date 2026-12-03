import { NextRequest, NextResponse } from 'next/server'
import { criarAdmissao } from '@/lib/admissao'

export const dynamic = 'force-dynamic'

// 03/12/2026: o botão "Ficha admissional" do painel do WhatsApp (roda no navegador, em localhost) cria o link aqui.
// Autenticação: chave própria do painel (ADMISSAO_PAINEL_CHAVE) no cabeçalho X-Painel-Chave — só cria link em branco.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Painel-Chave',
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

function baseUrl(req: NextRequest) {
  const env = process.env.NEXTAUTH_URL
  const host = req.headers.get('host')
  return (env && !env.includes('localhost'))
    ? env.replace(/\/$/, '')
    : (host && !host.includes('localhost') ? `https://${host}` : req.nextUrl.origin)
}

// POST { destinatario, empresa?, atendente? } → { url }
export async function POST(req: NextRequest) {
  const chave = process.env.ADMISSAO_PAINEL_CHAVE
  if (!chave || req.headers.get('x-painel-chave') !== chave) return NextResponse.json(null, { status: 401, headers: CORS })
  const body = await req.json().catch(() => ({}))
  const destinatario = String(body.destinatario ?? '').trim().slice(0, 200)
  if (!destinatario) return NextResponse.json({ error: 'destinatario obrigatório' }, { status: 400, headers: CORS })
  const empresa = String(body.empresa ?? '').trim().slice(0, 200) || null
  const atendente = String(body.atendente ?? '').trim().slice(0, 100) || 'Painel do WhatsApp'
  const l = await criarAdmissao(destinatario, empresa, atendente)
  // link do cliente sempre no domínio da Nauta (o NEXTAUTH_URL é o obrigo.com.br)
  const base = baseUrl(req).includes('obrigo.com.br') ? 'https://nautacontabilidade.com.br' : baseUrl(req)
  return NextResponse.json({ url: `${base}/admissao/${l.token}` }, { headers: CORS })
}
