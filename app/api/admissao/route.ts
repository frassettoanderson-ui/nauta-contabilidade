import { NextRequest, NextResponse } from 'next/server'
import { criarAdmissao, listarAdmissoes } from '@/lib/admissao'

export const dynamic = 'force-dynamic'

// 03/12/2026: o botão "Ficha admissional" do painel do WhatsApp (roda no navegador, em localhost) cria o link aqui; o ícone
// de visualizar e o robô do PC (aviso na conversa + Word na pasta) listam as fichas preenchidas.
// Autenticação: chave própria do painel (ADMISSAO_PAINEL_CHAVE) no cabeçalho X-Painel-Chave.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Painel-Chave',
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

// link do cliente sempre no domínio da Nauta (o NEXTAUTH_URL é o obrigo.com.br)
function baseUrl(req: NextRequest) {
  const env = process.env.NEXTAUTH_URL
  const host = req.headers.get('host')
  const b = (env && !env.includes('localhost'))
    ? env.replace(/\/$/, '')
    : (host && !host.includes('localhost') ? `https://${host}` : req.nextUrl.origin)
  return b.includes('obrigo.com.br') ? 'https://nautacontabilidade.com.br' : b
}

const autorizado = (req: NextRequest) => {
  const chave = process.env.ADMISSAO_PAINEL_CHAVE
  return !!chave && req.headers.get('x-painel-chave') === chave
}

// POST { destinatario, empresa?, atendente?, fone?, bot? } → { url_funcionario, url_empregador }
export async function POST(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json(null, { status: 401, headers: CORS })
  const body = await req.json().catch(() => ({}))
  const destinatario = String(body.destinatario ?? '').trim().slice(0, 200)
  if (!destinatario) return NextResponse.json({ error: 'destinatario obrigatório' }, { status: 400, headers: CORS })
  const empresa = String(body.empresa ?? '').trim().slice(0, 200) || null
  const atendente = String(body.atendente ?? '').trim().slice(0, 100) || 'Painel do WhatsApp'
  const l = await criarAdmissao(destinatario, empresa, atendente, String(body.fone ?? ''), String(body.bot ?? ''))
  // 03/12/2026 (2): dois links — funcionário e empregador
  const b = baseUrl(req)
  return NextResponse.json({ url: `${b}/admissao/${l.token}`, url_funcionario: `${b}/admissao/${l.token}`, url_empregador: `${b}/admissao/${l.tokEmp}` }, { headers: CORS })
}

// GET ?fone=55...  ou  ?desde=ISO → fichas preenchidas (com o link de visualizar/imprimir)
export async function GET(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json(null, { status: 401, headers: CORS })
  const fone = req.nextUrl.searchParams.get('fone') ?? ''
  const desde = req.nextUrl.searchParams.get('desde') ?? ''
  if (!fone && !desde) return NextResponse.json({ error: 'informe fone ou desde' }, { status: 400, headers: CORS })
  const base = baseUrl(req)
  const lista = await listarAdmissoes(fone, desde)
  return NextResponse.json(lista.map(l => ({ ...l, url_ficha: `${base}/admissao/${l.token}/ficha` })), { headers: CORS })
}
