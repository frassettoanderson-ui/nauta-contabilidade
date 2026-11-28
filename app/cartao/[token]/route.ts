import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { leadDoToken } from '@/lib/cartao-link'
import { getCartaoRecorrente, setCartaoRecorrente } from '@/lib/asaas'
import { avisarEquipe } from '@/lib/cobranca-envio'

// 28/11/2026: página pública /cartao/<token> — o cliente ativa sozinho o cartão de crédito recorrente.
// GET só mostra a página (pré-visualização do WhatsApp não ativa nada); a ativação é no botão (POST).
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const brl = (n: number) => `R$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
const dataBR = (iso: string | null) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''

function pagina(titulo: string, corpo: string, status = 200) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(titulo)}</title>
<style>body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#f3f5f9;color:#1e293b}
.c{max-width:460px;margin:40px auto;padding:0 16px}.k{background:#fff;border-radius:16px;padding:28px;box-shadow:0 4px 20px rgba(14,34,64,.08)}
h1{font-size:20px;margin:0 0 12px;color:#0e2240}p{line-height:1.55;margin:0 0 12px}ul{padding-left:18px;line-height:1.6}
button,a.b{display:block;width:100%;box-sizing:border-box;text-align:center;border:0;border-radius:10px;padding:14px;font-size:16px;font-weight:bold;background:#F47920;color:#fff;cursor:pointer;text-decoration:none;margin-top:8px}
small{color:#64748b;display:block;margin-top:14px;line-height:1.5}</style></head>
<body><div class="c"><div class="k">${corpo}</div><small style="text-align:center">Atuan Contabilidade Digital</small></div></body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}

async function empresaDo(leadId: string) {
  const r = await pool.query(`SELECT COALESCE(c.emp_nome, l.nome) AS empresa, COALESCE(l.contabilidade,'atuan') AS contab
                                FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [leadId])
  return r.rows[0] as { empresa: string; contab: string } | undefined
}

const invalido = () => pagina('Link inválido', '<h1>Link inválido</h1><p>Este link não é válido. Fale com a gente pelo WhatsApp que enviamos um novo.</p>', 404)

export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const leadId = leadDoToken(params.token)
  const emp = leadId ? await empresaDo(leadId) : undefined
  if (!leadId || !emp || emp.contab === 'nauta') return invalido()
  let st: Awaited<ReturnType<typeof getCartaoRecorrente>> | null = null
  try { st = await getCartaoRecorrente(leadId) } catch { /* segue */ }
  if (!st?.assinatura) return pagina('Pagamento recorrente', `<h1>Pagamento recorrente</h1><p>Ainda não conseguimos ativar o cartão para a <b>${esc(emp.empresa)}</b> por aqui. Fale com a gente pelo WhatsApp que ativamos para você.</p>`)
  if (st.ativo) {
    return pagina('Cartão recorrente ativo', `<h1>Cartão recorrente já está ativo ✅</h1><p>O honorário da <b>${esc(emp.empresa)}</b> já está no cartão de crédito recorrente.</p>` +
      (st.link ? `<p>Se ainda não cadastrou o cartão, é só pagar a próxima mensalidade${st.vencimento ? ` (vence ${dataBR(st.vencimento)}${st.valor ? ', ' + brl(st.valor) : ''})` : ''} com ele:</p><a class="b" href="${esc(st.link)}">Cadastrar o cartão</a>` : ''))
  }
  return pagina('Ativar cartão recorrente', `<h1>Pagamento no cartão de crédito recorrente</h1>
<p>Ative para a <b>${esc(emp.empresa)}</b> e não se preocupe mais com boleto ou PIX:</p>
<ul><li>você cadastra o cartão uma única vez, pagando a próxima mensalidade;</li><li>as mensalidades seguintes são cobradas no cartão automaticamente, todo mês;</li><li>se quiser voltar para boleto/PIX, é só nos avisar.</li></ul>
<form method="post"><button type="submit">Ativar e cadastrar o cartão</button></form>
<small>Pagamento processado com segurança pelo Asaas. Débitos já vencidos continuam podendo ser pagos pelo boleto/PIX que enviamos.</small>`)
}

export async function POST(_req: NextRequest, { params }: { params: { token: string } }) {
  const leadId = leadDoToken(params.token)
  const emp = leadId ? await empresaDo(leadId) : undefined
  if (!leadId || !emp || emp.contab === 'nauta') return invalido()
  try {
    const antes = await getCartaoRecorrente(leadId)
    const r = antes.ativo ? antes : await setCartaoRecorrente(leadId, true)
    if (!antes.ativo) { try { await avisarEquipe(`💳 *Cartão recorrente ativado pelo cliente*\n\n${emp.empresa} ativou o pagamento do honorário no cartão de crédito recorrente pelo link da cobrança.${r.vencimento ? `\nPróxima mensalidade: ${dataBR(r.vencimento)}${r.valor ? ' · ' + brl(r.valor) : ''}` : ''}`) } catch { /* aviso não impede */ } }
    if (r.link) return NextResponse.redirect(r.link, 303)
    return pagina('Cartão recorrente ativado', `<h1>Pronto! ✅</h1><p>O cartão recorrente foi ativado para a <b>${esc(emp.empresa)}</b>. Na próxima mensalidade você recebe o link para cadastrar o cartão.</p>`)
  } catch {
    return pagina('Não foi possível ativar', '<h1>Não foi possível ativar agora</h1><p>Tente de novo em alguns minutos ou fale com a gente pelo WhatsApp que ativamos para você.</p>', 500)
  }
}
