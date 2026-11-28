import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { leadDoToken } from '@/lib/cartao-link'
import { getCartaoRecorrente, setCartaoRecorrente } from '@/lib/asaas'
import { avisarEquipe } from '@/lib/cobranca-envio'

// 28/11/2026: página pública /cartao/<token> — o cliente ativa sozinho o pagamento automático no cartão de crédito.
// GET só mostra a página (pré-visualização do WhatsApp não ativa nada); a ativação é no botão (POST).
// 28/11 (usuário: "não ficou muito claro, para fazer o recorrente"): passo a passo com valor/dia e tela do passo 2 após ativar.
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const brl = (n: number) => `R$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
const dataBR = (iso: string | null | undefined) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''

function pagina(titulo: string, corpo: string, status = 200) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(titulo)}</title>
<style>
body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#f3f5f9;color:#1e293b}
.c{max-width:480px;margin:32px auto;padding:0 16px}.k{background:#fff;border-radius:16px;padding:26px;box-shadow:0 4px 20px rgba(14,34,64,.08)}
.tag{display:inline-block;font-size:12px;font-weight:bold;color:#F47920;background:#fff3ea;border-radius:999px;padding:4px 10px;margin-bottom:10px}
h1{font-size:21px;line-height:1.3;margin:0 0 6px;color:#0e2240}.emp{margin:0 0 16px;color:#475569}
.res{display:flex;gap:10px;margin:0 0 18px}.res div{flex:1;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px}
.res span{display:block;font-size:12px;color:#64748b}.res b{font-size:16px;color:#0e2240}
h2{font-size:15px;margin:0 0 10px;color:#0e2240}
ol{list-style:none;padding:0;margin:0 0 18px;counter-reset:p}ol li{position:relative;padding:0 0 12px 40px;line-height:1.5;counter-increment:p}
ol li:before{content:counter(p);position:absolute;left:0;top:-2px;width:28px;height:28px;border-radius:50%;background:#0e2240;color:#fff;font-weight:bold;font-size:14px;display:flex;align-items:center;justify-content:center}
button,a.b{display:block;width:100%;box-sizing:border-box;text-align:center;border:0;border-radius:12px;padding:15px;font-size:16px;font-weight:bold;background:#F47920;color:#fff;cursor:pointer;text-decoration:none}
.ok{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;border-radius:12px;padding:12px 14px;margin:0 0 16px;line-height:1.5}
.nota{font-size:13px;color:#64748b;line-height:1.5;margin:14px 0 0}.rod{text-align:center;font-size:12px;color:#94a3b8;margin-top:14px}
</style></head>
<body><div class="c"><div class="k">${corpo}</div><div class="rod">Atuan Contabilidade Digital · pagamento seguro processado pelo Asaas</div></div></body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}

async function dadosDo(leadId: string) {
  const r = await pool.query(
    `SELECT COALESCE(c.emp_nome, l.nome) AS empresa, COALESCE(l.contabilidade,'atuan') AS contab, l.valor_honorario,
            extract(day FROM l.honorario_vencimento)::int AS dia,
            (SELECT json_build_object('venc', to_char(fc.vencimento,'YYYY-MM-DD'), 'valor', fc.valor) FROM financeiro_cobrancas fc
              WHERE fc.lead_id = l.id AND fc.tipo = 'honorario' AND fc.status = 'PENDING' AND fc.vencimento >= current_date
              ORDER BY fc.vencimento LIMIT 1) AS prox
       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [leadId])
  return r.rows[0] as { empresa: string; contab: string; valor_honorario: string | null; dia: number | null; prox: { venc: string; valor: number } | null } | undefined
}

const invalido = () => pagina('Link inválido', '<h1>Link inválido</h1><p>Este link não é válido. Fale com a gente pelo WhatsApp que enviamos um novo.</p>', 404)

function resumo(d: NonNullable<Awaited<ReturnType<typeof dadosDo>>>) {
  const valor = Number(d.prox?.valor ?? d.valor_honorario ?? 0)
  return `<div class="res"><div><span>Mensalidade</span><b>${brl(valor)}</b></div><div><span>Cobrança no cartão</span><b>${d.dia ? `todo dia ${d.dia}` : 'todo mês'}</b></div></div>`
}

function passo2(d: NonNullable<Awaited<ReturnType<typeof dadosDo>>>, link: string, venc: string | null, valor: number | null, jaEstava = false) {
  return pagina('Cadastre o cartão', `<span class="tag">Passo 2 de 2</span>
<h1>Agora é só cadastrar o cartão</h1><p class="emp">${esc(d.empresa)}</p>
<div class="ok">✅ ${jaEstava ? 'O pagamento automático no cartão já está ativado' : 'Pagamento automático no cartão <b>ativado</b>'}. Falta só informar o cartão.</div>
<ol><li>Toque no botão abaixo: abre a página de pagamento do Asaas com a mensalidade${venc ? ` de <b>${dataBR(venc)}</b>` : ''}${valor ? ` (<b>${brl(valor)}</b>)` : ''}. Se aparecer o aviso <i>"Cobrança anterior aguardando pagamento"</i>, toque em <b>PAGAR FATURA ATUAL</b>.</li>
<li>Preencha os dados do cartão e do titular e toque em <b>PAGAR</b> — essa mensalidade é paga na hora.</li>
<li>Pronto! As próximas mensalidades são cobradas <b>sozinhas</b> nesse cartão${d.dia ? `, todo dia ${d.dia}` : ''}.</li></ol>
<a class="b" href="${esc(link)}">Cadastrar o cartão agora</a>
<p class="nota">Depois dessa primeira, cada mensalidade é cobrada no cartão na data de vencimento. Para voltar ao boleto/PIX, é só nos avisar.</p>`)
}

export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const leadId = leadDoToken(params.token)
  const d = leadId ? await dadosDo(leadId) : undefined
  if (!leadId || !d || d.contab === 'nauta') return invalido()
  let st: Awaited<ReturnType<typeof getCartaoRecorrente>> | null = null
  try { st = await getCartaoRecorrente(leadId) } catch { /* segue */ }
  if (!st?.assinatura) return pagina('Pagamento automático no cartão', `<h1>Pagamento automático no cartão</h1><p class="emp">${esc(d.empresa)}</p><p>Ainda não conseguimos ativar por aqui. Fale com a gente pelo WhatsApp que ativamos para você.</p>`)
  if (st.ativo) {
    if (st.link) return passo2(d, st.link, st.vencimento, st.valor, true)
    return pagina('Pagamento automático ativo', `<h1>Pagamento automático já está ativo ✅</h1><p class="emp">${esc(d.empresa)}</p>${resumo(d)}<p>As mensalidades são cobradas automaticamente no cartão cadastrado. Não precisa fazer mais nada.</p>`)
  }
  return pagina('Pagamento automático no cartão', `<span class="tag">Passo 1 de 2</span>
<h1>Pague o honorário no cartão de crédito, de forma automática</h1><p class="emp">${esc(d.empresa)}</p>
${resumo(d)}
<h2>Como funciona (leva 2 minutos)</h2>
<ol><li>Toque em <b>Ativar pagamento automático</b>, aqui embaixo.</li>
<li>Abre a página de pagamento do Asaas${d.prox ? ` com a mensalidade de <b>${dataBR(d.prox.venc)}</b>` : ''}: preencha os dados do cartão e toque em <b>PAGAR</b> (essa mensalidade é paga na hora).</li>
<li>Pronto! Todo mês a mensalidade é cobrada <b>sozinha</b> no mesmo cartão — sem boleto, sem PIX, sem lembrete.</li></ol>
<form method="post"><button type="submit">Ativar pagamento automático</button></form>
<p class="nota">Honorários já vencidos não entram no cartão: continuam pelo boleto/PIX que enviamos. Para cancelar o pagamento automático, é só nos avisar.</p>`)
}

export async function POST(_req: NextRequest, { params }: { params: { token: string } }) {
  const leadId = leadDoToken(params.token)
  const d = leadId ? await dadosDo(leadId) : undefined
  if (!leadId || !d || d.contab === 'nauta') return invalido()
  try {
    const antes = await getCartaoRecorrente(leadId)
    const r = antes.ativo ? antes : await setCartaoRecorrente(leadId, true)
    if (!antes.ativo) { try { await avisarEquipe(`💳 *Cartão recorrente ativado pelo cliente*\n\n${d.empresa} ativou o pagamento do honorário no cartão de crédito recorrente pelo link da cobrança.${r.vencimento ? `\nPróxima mensalidade: ${dataBR(r.vencimento)}${r.valor ? ' · ' + brl(r.valor) : ''}` : ''}`) } catch { /* aviso não impede */ } }
    if (r.link) return passo2(d, r.link, r.vencimento, r.valor, antes.ativo)
    return pagina('Pagamento automático ativado', `<h1>Pagamento automático ativado ✅</h1><p class="emp">${esc(d.empresa)}</p><div class="ok">Na próxima mensalidade enviamos o link para você cadastrar o cartão — a partir dela, a cobrança é automática.</div>`)
  } catch {
    return pagina('Não foi possível ativar', '<h1>Não foi possível ativar agora</h1><p>Tente de novo em alguns minutos ou fale com a gente pelo WhatsApp que ativamos para você.</p>', 500)
  }
}
