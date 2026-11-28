import { NextResponse } from 'next/server'

// 28/11/2026: /cartao sem o código do cliente (link cortado) — explica em vez de dar erro
export const dynamic = 'force-dynamic'
export function GET() {
  const html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link incompleto</title>' +
    '<style>body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#f3f5f9;color:#1e293b}.c{max-width:460px;margin:40px auto;padding:0 16px}.k{background:#fff;border-radius:16px;padding:28px;box-shadow:0 4px 20px rgba(14,34,64,.08)}h1{font-size:20px;margin:0 0 12px;color:#0e2240}p{line-height:1.55}</style></head>' +
    '<body><div class="c"><div class="k"><h1>Link incompleto</h1><p>O link para ativar o cartão de crédito recorrente veio cortado. Abra o link completo que enviamos no WhatsApp ou fale com a gente que mandamos de novo.</p></div></div></body></html>'
  return new NextResponse(html, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}
