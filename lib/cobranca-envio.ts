import pool from './db'
import { emitCrmChange } from './realtime'
import { getOrCreatePixAuto } from './pix-automatico'
import { pixDaCobranca, getCartaoRecorrente, setCartaoRecorrente } from './asaas'
import { calcStatusFinanceiro, vencimentoAjustado } from './financeiro-calc'
import { referenciaDe } from './referencia'
import { gerarCobrancaAtraso } from './asaas'
import { MODELOS_COBRANCA, preencherModelo } from './cobranca-modelos'
import { linkCartao } from './cartao-link'

// ─── Régua de cobrança pelos canais da Nauta ─────────────────────────────────
// WhatsApp: API pública do Whats Profissional (número do atendimento) — sem custo por msg.
// E-mail: SMTP (Titan) — opcional, só se SMTP_* estiver configurado.
// Cadência: D-3 (lembrete), D0 (vencimento), D+3 (atraso). Cada envio fica em cobranca_envios.
// Quem está no Pix Automático (autorização ACTIVE) NÃO recebe a régua.
// Proteção do chip: 3 variações de texto sorteadas, intervalo entre envios, horário comercial.

// 'disponivel' = aviso de que a fatura foi gerada (disparo inicial); substitui o lembrete D-3 daquela cobrança.
export type TipoEnvio = 'disponivel' | 'lembrete' | 'vencimento' | 'atraso' | 'prometido'
const RAND = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)]

// Texto principal (sem o PIX/boleto embutidos — eles vão em mensagens separadas,
// senão o WhatsApp cria preview da URL e embola o código copia-e-cola).
// Estilo aprovado: saudação por horário + "Honorário", vencimento 📅, valor 💰,
// "chave PIX e Boleto", fecho cordial. 3 variações por tipo (proteção do chip).
const MENSAGENS: Record<TipoEnvio, string[]> = {
  disponivel: [
    '{saudacao} {nome}!!!\n\nSeu Honorário já está disponível para pagamento! 😊\n\nO vencimento é dia *{venc}* 📅\nno valor de *{valor}* 💰\n\nSegue abaixo a chave PIX e Boleto para pagar conforme sua preferência!\n\nAgradecemos a parceria e desejamos um excelente mês!!',
    '{saudacao} {nome}!!!\n\nO seu Honorário deste mês já está liberado para pagamento 😉\n\nVencimento dia *{venc}* 📅\nno valor de *{valor}* 💰\n\nLogo abaixo deixo a chave PIX e o Boleto para você escolher como pagar!\n\nObrigado pela parceria e um ótimo mês!!',
    '{saudacao} {nome}!!!\n\nJá está disponível o seu Honorário 🙏\n\nVence dia *{venc}* 📅\nValor: *{valor}* 💰\n\nAbaixo você encontra a chave PIX e o Boleto para pagar como preferir!\n\nAgradecemos a confiança e desejamos um excelente mês!!',
  ],
  lembrete: [
    '{saudacao} {nome}!!!\n\nPassando para lembrar do seu Honorário 😊\n\nO vencimento é dia *{venc}* 📅\nno valor de *{valor}* 💰\n\nSegue abaixo a chave PIX e o Boleto para pagar conforme sua preferência!\n\nAgradecemos a parceria e desejamos um excelente mês!!',
    '{saudacao} {nome}!!!\n\nSeu Honorário está chegando 😉\n\nVence dia *{venc}* 📅\nno valor de *{valor}* 💰\n\nLogo abaixo deixo a chave PIX e o Boleto para facilitar o pagamento!\n\nObrigado pela parceria e um ótimo mês!!',
    '{saudacao} {nome}!!!\n\nLembrete amigável do seu Honorário 🙏\n\nVencimento: *{venc}* 📅\nValor: *{valor}* 💰\n\nAbaixo você encontra a chave PIX e o Boleto para pagar como preferir!\n\nAgradecemos a confiança e desejamos um excelente mês!!',
  ],
  vencimento: [
    '{saudacao} {nome}!!!\n\nSeu Honorário já está disponível para pagamento! 😊\n\nO vencimento é dia *{venc}* 📅\nno valor de *{valor}* 💰\n\nSegue abaixo a chave PIX e Boleto para pagar conforme sua preferência!\n\nAgradecemos a parceria e desejamos um excelente mês!!',
    '{saudacao} {nome}!!!\n\nSeu Honorário está disponível para pagamento hoje 😉\n\nVencimento: *{venc}* 📅\nValor: *{valor}* 💰\n\nLogo abaixo deixo a chave PIX e o Boleto para você escolher como pagar!\n\nSe já efetuou o pagamento, pode desconsiderar. Um ótimo mês!!',
    '{saudacao} {nome}!!!\n\nPassando para avisar que seu Honorário vence hoje 🙏\n\nDia *{venc}* 📅 · no valor de *{valor}* 💰\n\nSegue abaixo a chave PIX e o Boleto para pagar da forma que preferir!\n\nAgradecemos a parceria e desejamos um excelente mês!!',
  ],
  // Prazo prometido no acionamento: no dia combinado, link com valor reajustado (multa + juros)
  prometido: [
    '{saudacao} {nome}!!!\n\nConforme combinado, segue para pagamento o seu Honorário 😊\n\nVencimento original: *{venc}* 📅\nValor atualizado: *{valor}* 💰 (com multa e juros)\n\nAbaixo a chave PIX e o Boleto para pagar conforme sua preferência!\n\nAgradecemos a parceria!!',
    '{saudacao} {nome}!!!\n\nConforme combinado, segue para pagamento 🙏\n\nHonorário vencido em *{venc}* 📅\nValor atualizado: *{valor}* 💰 (multa e juros incluídos)\n\nLogo abaixo deixo a chave PIX e o Boleto para facilitar!\n\nObrigado pela parceria!!',
    '{saudacao} {nome}!!!\n\nConforme combinado, segue o link para pagamento do seu Honorário 😉\n\nVencimento original: *{venc}* 📅 · valor atualizado *{valor}* 💰 (com multa e juros)\n\nSegue abaixo a chave PIX e o Boleto!\n\nAgradecemos a confiança!!',
  ],
  atraso: [
    '{saudacao} {nome}!!!\n\nNotamos que seu Honorário ainda consta em aberto 🙏\n\nVenceu dia *{venc}* 📅\nno valor de *{valor}* 💰\n\nSegue abaixo a chave PIX e Boleto para regularizar. Se já pagou, pode desconsiderar!\n\nContamos com você e agradecemos a parceria!!',
    '{saudacao} {nome}!!!\n\nSeu Honorário está pendente por aqui 😊\n\nVencimento era dia *{venc}* 📅\nvalor de *{valor}* 💰\n\nDeixo abaixo a chave PIX e o Boleto para facilitar. Se já efetuou, nos envia o comprovante?\n\nObrigado pela parceria!!',
    '{saudacao} {nome}!!!\n\nPassando para alinhar seu Honorário em aberto 🙏\n\nVenceu em *{venc}* 📅 · *{valor}* 💰\n\nSegue abaixo a chave PIX e o Boleto. Conseguimos combinar o pagamento?\n\nEstamos à disposição e agradecemos a parceria!!',
  ],
}
const PIX_AUTO_RODAPE = 'ℹ️ Pagando por este PIX, os próximos honorários entram no Pix Automático — você autoriza uma vez no app do banco e não precisa mais se preocupar com boleto.'
const ASSUNTO: Record<TipoEnvio, string> = {
  disponivel: 'Honorário {empresa} — disponível para pagamento (vence {venc})',
  lembrete: 'Honorário {empresa} — vence em {venc}',
  vencimento: 'Honorário {empresa} — vence hoje',
  atraso: 'Honorário {empresa} — em aberto desde {venc}',
  prometido: 'Honorário {empresa} — conforme combinado, segue para pagamento',
}

const brl = (n: number) => `R$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const primeiroNome = (n: string) => (n || '').trim().split(/\s+/)[0] || 'cliente'
// Saudação pelo horário (fuso America/Sao_Paulo no servidor): Bom dia / Boa tarde / Boa noite
const saudacao = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite' }
const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '')

interface Vencido { venc: string; valor: number; link: string }
interface Ctx { leadId: string; empresaId: string | null; nome: string; empresa: string; whatsapp: string; email: string; cobrancaId: string | null; valor: number; venc: string; ref: string; link: string; pix: string; pixRotulo?: string; vencidos?: Vencido[] }

// 30/11/2026 (usuário: "colocando o CNPJ como chave e tem que dar baixa automático"): o PIX continua sendo o copia e cola
// da COBRANÇA (é ele que dá a baixa automática no Asaas), mas antes do código vai uma linha com a chave PIX de verdade.
// A chave é lida do próprio QR dinâmico (o mesmo JWS que o banco do cliente consulta) — sai sempre a chave real (hoje o CNPJ).
const fmtChave = (k: string) => /^\d{14}$/.test(k) ? k.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : k
// o QR traz o nome do recebedor cortado em 25 letras ('ATUAN CONTABILIDADE DIGIT'): tira a palavra cortada
const nomeRec = (n: unknown) => { let x = String(n || '').trim(); if (!x) return ''; if (x.length >= 25) x = x.replace(/\s+\S*$/, ''); return ` (${x})` }
async function rotuloPix(payload: string): Promise<string> {
  const padrao = '💠 *PIX copia e cola* — copie o código abaixo e cole no app do seu banco, em *Pix › Copia e Cola*.'
  try {
    let url = ''
    for (let i = 0; i + 4 <= payload.length;) {
      const t = payload.slice(i, i + 2), n = Number(payload.slice(i + 2, i + 4)), v = payload.slice(i + 4, i + 4 + n); i += 4 + n
      if (t === '26') for (let j = 0; j + 4 <= v.length;) {
        const t2 = v.slice(j, j + 2), n2 = Number(v.slice(j + 2, j + 4)); if (t2 === '25') url = v.slice(j + 4, j + 4 + n2); j += 4 + n2
      }
    }
    if (!url) return padrao
    const r = await fetch('https://' + url, { signal: AbortSignal.timeout(6000) })
    const parte = (await r.text()).split('.')[1] || ''
    const d = JSON.parse(Buffer.from(parte.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    const chave = String(d?.chave || '')
    if (!chave) return padrao
    const tipo = /^\d{14}$/.test(chave) ? 'CNPJ ' : ''
    return `💠 *PIX copia e cola* — chave PIX ${tipo}*${fmtChave(chave)}*${nomeRec(d?.recebedor?.nome)}\nCopie o código abaixo e cole no app do seu banco, em *Pix › Copia e Cola*. O pagamento é identificado na hora.`
  } catch { return padrao }
}

// Honorários vencidos em aberto (fora a cobrança do envio) — vão junto no lembrete do mês (05/11/2026)
async function boletosVencidos(leadId: string, exceto: string | null): Promise<Vencido[]> {
  const r = await pool.query(
    `SELECT to_char(vencimento,'YYYY-MM-DD') AS v, valor, invoice_url FROM financeiro_cobrancas
      WHERE lead_id = $1 AND tipo = 'honorario' AND status IN ('PENDING','OVERDUE') AND ($2::text IS NULL OR id::text <> $2)
        AND (vencimento < current_date OR competencia < date_trunc('month', current_date))
      ORDER BY vencimento`, [leadId, exceto]
  )
  return r.rows.map((x: { v: string; valor: string; invoice_url: string | null }) => ({ venc: dataBR(x.v), valor: Number(x.valor || 0), link: x.invoice_url || '' }))
}

async function contexto(leadId: string, cobrancaId?: string, tipo?: TipoEnvio): Promise<Ctx> {
  const r = await pool.query(
    `SELECT l.id, l.nome, l.whatsapp, l.email, l.valor_honorario, l.empresa_id, to_char(l.honorario_vencimento,'YYYY-MM-DD') AS honorario_vencimento,
            l.fin_resp_nome, l.fin_resp_email, l.fin_resp_whatsapp,
            c.emp_nome, c.cli_nome_completo, c.emp_telefone, c.emp_email
       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [leadId]
  )
  const l = r.rows[0]
  if (!l) throw new Error('Lead não encontrado')
  const cob = cobrancaId
    ? (await pool.query(`SELECT id, asaas_payment_id, valor, to_char(vencimento,'YYYY-MM-DD') AS vencimento, to_char(competencia,'YYYY-MM-DD') AS competencia, invoice_url FROM financeiro_cobrancas WHERE id = $1`, [cobrancaId])).rows[0]
    : (await pool.query(`SELECT id, asaas_payment_id, valor, to_char(vencimento,'YYYY-MM-DD') AS vencimento, to_char(competencia,'YYYY-MM-DD') AS competencia, invoice_url
                           FROM financeiro_cobrancas
                          WHERE lead_id = $1 AND tipo = 'honorario' AND status IN ('PENDING','OVERDUE')
                            -- atraso: só cobrança JÁ vencida ou de mês passado (link do atraso) — nunca a do mês corrente
                            AND ($2::boolean = false OR vencimento < current_date OR competencia < date_trunc('month', current_date))
                          ORDER BY competencia ASC, vencimento ASC LIMIT 1`, [leadId, tipo === 'atraso'])).rows[0]
  // PIX/boleto só existem quando há cobrança Asaas. Clientes fora do Asaas (anteriores à
  // adesão) são cobrados "do jeito antigo": mensagem só com honorário/vencimento, sem link.
  let pix = ''
  if (cob) {
    try { pix = (await getOrCreatePixAuto(leadId)).payload || '' } catch { /* Pix Automático indisponível/não elegível */ }
    if (!pix && cob.asaas_payment_id) { try { pix = await pixDaCobranca(cob.asaas_payment_id) } catch { /* segue sem pix */ } }
  }
  // Vencimento: da cobrança Asaas, ou calculado pelo honorário (clientes fora do Asaas)
  let venc = cob?.vencimento ? dataBR(cob.vencimento) : '—'
  // Mês dos serviços (referência) = mês anterior ao do vencimento da mensalidade
  let mesVenc: string | null = cob?.competencia ?? null
  // Link do atraso (cobrança de mês passado com vencimento novo): na mensagem vale o vencimento ORIGINAL
  if ((tipo === 'atraso' || tipo === 'prometido') && cob?.competencia && l.honorario_vencimento && String(cob.vencimento || '') >= new Date().toLocaleDateString('sv-SE')) {
    const dia = Number(String(l.honorario_vencimento).slice(8, 10))
    const y = Number(cob.competencia.slice(0, 4)), m = Number(cob.competencia.slice(5, 7))
    venc = dataBR(`${y}-${String(m).padStart(2, '0')}-${String(Math.min(dia, new Date(y, m, 0).getDate())).padStart(2, '0')}`)
  }
  if (!cob && l.honorario_vencimento) {
    try {
      const pg = await pool.query(`SELECT to_char(competencia,'YYYY-MM') AS comp FROM financeiro_pagamentos WHERE lead_id = $1 AND pago_em IS NOT NULL`, [leadId])
      const pagos = new Set(pg.rows.map((x: { comp: string }) => x.comp))
      const calc = calcStatusFinanceiro(l.honorario_vencimento, pagos)
      if (calc.proximoVencimento) {
        venc = dataBR(calc.proximoVencimento.toISOString().slice(0, 10))
        mesVenc = `${calc.proximoVencimento.getFullYear()}-${String(calc.proximoVencimento.getMonth() + 1).padStart(2, '0')}`
      }
    } catch { /* mantém '—' */ }
  }
  return {
    leadId, empresaId: l.empresa_id,
    // Destinatário = responsável pelo financeiro (cadastro da seção Financeiro); sem ele, o contato de sempre
    nome: primeiroNome(l.fin_resp_nome || l.cli_nome_completo || l.nome), empresa: l.emp_nome || l.nome,
    whatsapp: soDigitos(l.fin_resp_whatsapp || l.whatsapp || l.emp_telefone), email: l.fin_resp_email || l.emp_email || l.email || '',
    cobrancaId: cob?.id ?? null, valor: Number(cob?.valor ?? l.valor_honorario ?? 0),
    venc, ref: referenciaDe(mesVenc)?.extenso ?? '', link: cob?.invoice_url || '', pix,
  }
}

function montar(tipo: TipoEnvio, c: Ctx) {
  const fill = (t: string) => t
    .replace(/{saudacao}/g, saudacao()).replace(/{nome}/g, c.nome).replace(/{empresa}/g, c.empresa).replace(/{valor}/g, brl(c.valor)).replace(/{venc}/g, c.venc)
  const pixAuto = !!c.pix && /\/rec\//.test(c.pix) // payload de recorrência (Pix Automático)
  let corpo = fill(RAND(MENSAGENS[tipo]))
  if (c.ref) {
    // linha do mês dos serviços logo abaixo da linha do valor
    const linhas = corpo.split('\n')
    const i = linhas.findIndex(x => x.includes(brl(c.valor)))
    linhas.splice(i >= 0 ? i + 1 : linhas.length, 0, `📋 Referente aos serviços de *${c.ref}*`)
    corpo = linhas.join('\n')
  }
  // Tem honorário vencido: avisa antes da linha da chave PIX/boleto e manda os boletos juntos
  if (c.vencidos?.length) {
    const um = c.vencidos.length === 1
    const aviso = [
      `⚠️ *Atenção:* ${um ? 'consta também um honorário *vencido* em aberto' : `constam também *${c.vencidos.length} honorários vencidos* em aberto`}:`,
      ...c.vencidos.map(v => `• Venceu em *${v.venc}* · *${brl(v.valor)}*`),
      `• Vence em *${c.venc}* · *${brl(c.valor)}* (honorário do mês)`,
      `*Total em aberto: ${brl(c.vencidos.reduce((t, v) => t + v.valor, 0) + c.valor)}*`,
      '',
      `Seguem abaixo ${um ? 'os dois boletos' : 'todos os boletos'}: o vencido e o do mês.`,
      // 06/11/2026 (usuário): deixar claro que o PIX é só do mês
      ...(c.pix ? [`💡 A chave PIX paga *somente o honorário do mês*. ${um ? 'O vencido é pago pelo link *Boleto vencido*' : 'Os vencidos são pagos pelos links *Boleto vencido*'}.`] : []),
      '',
    ]
    const linhas = corpo.split('\n')
    const i = linhas.findIndex(x => /chave PIX/i.test(x))
    linhas.splice(i >= 0 ? i : linhas.length, 0, ...aviso)
    corpo = linhas.join('\n')
  }
  return { corpo, assunto: fill(ASSUNTO[tipo]) + (c.vencidos?.length ? ' + honorário vencido' : ''), pixAuto }
}

// Boletos com nome simples: "Boleto vencido (dd/mm/aaaa)" e "Boleto do mês (vence dd/mm/aaaa)"
function boletos(c: Ctx): { rotulo: string; link: string }[] {
  if (!c.vencidos?.length) return c.link ? [{ rotulo: 'Boleto', link: c.link }] : []
  return [
    ...c.vencidos.filter(v => v.link).map(v => ({ rotulo: `Boleto vencido (${v.venc})`, link: v.link })),
    ...(c.link ? [{ rotulo: `Boleto do mês (vence ${c.venc})`, link: c.link }] : []),
  ]
}

// Monta as partes do WhatsApp: texto → PIX (sozinho, fácil de copiar) → boleto(s) → aviso Pix Automático
function partesWhats(corpo: string, c: Ctx, pixAuto: boolean): string[] {
  const partes = [corpo]
  if (c.pix) { if (c.pixRotulo) partes.push(c.pixRotulo); partes.push(c.pix) }
  for (const b of boletos(c)) partes.push(`📄 ${b.rotulo}: ${b.link}`)
  if (pixAuto) partes.push(PIX_AUTO_RODAPE)
  return partes
}
// Corpo do e-mail em HTML. O código PIX vai dentro de um <a> (bloco monoespaçado):
// assim o Gmail/Outlook não quebra o copia-e-cola em "metade link, metade texto" por causa
// do espaço no nome do recebedor — o código fica inteiro e copiável. Também devolve um
// texto puro de fallback.
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function corpoEmail(corpo: string, c: Ctx, pixAuto: boolean): { html: string; text: string } {
  const corpoLimpo = corpo.replace(/\*/g, '') // sem o negrito do WhatsApp
  const box = 'display:block;font-family:Consolas,Menlo,monospace;font-size:13px;line-height:1.4;word-break:break-all;background:#f3f5f9;border:1px solid #e2e8f0;border-radius:8px;padding:12px;color:#0e2240;text-decoration:none'
  const h: string[] = ['<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1e293b;line-height:1.55">']
  h.push(`<p style="margin:0 0 12px;white-space:pre-line">${escHtml(corpoLimpo)}</p>`)
  if (c.pix) {
    h.push(`<p style="margin:14px 0 6px;font-weight:bold">${escHtml((c.pixRotulo || 'PIX copia e cola:').replace(/\*/g, ''))}</p>`)
    h.push(`<a href="${escHtml(c.link || '#')}" style="${box}">${escHtml(c.pix)}</a>`)
    h.push('<p style="margin:6px 0 0;color:#64748b;font-size:12px">Toque/segure o código acima para copiar.</p>')
  }
  for (const b of boletos(c)) h.push(`<p style="margin:16px 0 0"><a href="${escHtml(b.link)}" style="color:#F47920;font-weight:bold">📄 ${escHtml(b.rotulo === 'Boleto' ? 'Abrir boleto / fatura' : b.rotulo)}</a></p>`)
  if (pixAuto) h.push(`<p style="margin:16px 0 0;color:#64748b;font-size:12px">${escHtml(PIX_AUTO_RODAPE)}</p>`)
  h.push('</div>')

  const t: string[] = [corpoLimpo, '']
  if (c.pix) t.push((c.pixRotulo || 'PIX copia e cola:').replace(/\*/g, ''), c.pix, '')
  for (const b of boletos(c)) t.push(`${b.rotulo}: ${b.link}`, '')
  if (pixAuto) t.push(PIX_AUTO_RODAPE)
  return { html: h.join(''), text: t.join('\n').trim() }
}

// ── Canais ───────────────────────────────────────────────────────────────────
// 30/10/2026 (usuário: "mude para o painel da elliza"): com ELLIZA_PONTE_URL configurado, o WhatsApp da cobrança sai pela Elliza
// (PC do escritório, pelo túnel 127.0.0.1:14720), com o ok da equipe em Entregas de documentos; carteira Nauta pelo 5194, Atuan pelo 7297.
// Ligado de fato em 05/11/2026: o WhatsPro estava desconectado desde 20/10.
const pelaElliza = () => !!(process.env.ELLIZA_PONTE_URL && process.env.ELLIZA_PONTE_CHAVE)
export const whatsConfigurado = () => pelaElliza() || !!process.env.WHATSPRO_TOKEN

// Saída do WhatsApp de toda cobrança (régua, lembrete, Cobrar, avulso): Elliza se configurada, senão WhatsPro
async function sairWhats(phone: string, messages: string[], empresaId: string | null, empresa: string, tipo: string) {
  return pelaElliza() ? enviarWhatsElliza(phone, messages, empresaId, empresa, tipo) : enviarWhats(phone, messages)
}

async function enviarWhatsElliza(phone: string, messages: string[], empresaId: string | null, empresa: string, tipo: string) {
  let p = soDigitos(phone)
  if (p.length === 10 || p.length === 11) p = '55' + p
  if (p.length < 12) throw new Error('telefone inválido')
  let slug = ''
  if (empresaId) { try { slug = (await pool.query(`SELECT slug FROM empresas WHERE id = $1`, [empresaId])).rows[0]?.slug || '' } catch { /* segue */ } }
  let res: Response
  try {
    res = await fetch(`${process.env.ELLIZA_PONTE_URL}/whatsapp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Entregas-Chave': process.env.ELLIZA_PONTE_CHAVE as string, 'X-Usuario': 'regua' },
      body: JSON.stringify({ phone: p, messages, empresa, slug, tipo }), signal: AbortSignal.timeout(60000),
    })
  } catch { throw new Error('Elliza: o computador do escritório não respondeu (desligado ou sem internet)') }
  const txt = await res.text()
  if (!res.ok) throw new Error(`Elliza ${res.status}: ${txt.slice(0, 200)}`)
  return p
}
export const emailConfigurado = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)

// Envia uma ou mais mensagens em sequência (partes: texto, PIX, boleto…) pelo mesmo número
async function enviarWhats(phone: string, messages: string[]) {
  const token = process.env.WHATSPRO_TOKEN
  if (!token) throw new Error('WHATSPRO_TOKEN não configurado')
  let p = soDigitos(phone)
  if (p.length === 10 || p.length === 11) p = '55' + p
  if (p.length < 12) throw new Error('telefone inválido')
  for (let i = 0; i < messages.length; i++) {
    const res = await fetch('https://api-v2.whatsprofissional.com/api/public/send-message', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, phone: p, message: messages[i] }),
    })
    const txt = await res.text()
    if (!res.ok) throw new Error(`WhatsPro ${res.status}: ${txt.slice(0, 200)}`)
    if (i < messages.length - 1) await new Promise(r => setTimeout(r, 1500)) // ordem garantida entre as partes
  }
  return p
}

async function enviarEmail(to: string, subject: string, html: string, text: string) {
  if (!emailConfigurado()) throw new Error('SMTP não configurado')
  const nodemailer = (await import('nodemailer')).default
  const port = Number(process.env.SMTP_PORT || 465)
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
  await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, html, text })
  return to
}

async function registrar(c: Ctx, tipo: TipoEnvio, canal: string, destino: string, mensagem: string, ok: boolean, erro?: string) {
  await pool.query(
    `INSERT INTO cobranca_envios (empresa_id, lead_id, cobranca_id, tipo, canal, destino, mensagem, ok, erro) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [c.empresaId, c.leadId, c.cobrancaId, tipo, canal, destino, mensagem, ok, erro ?? null]
  )
}

/** Envia (WhatsApp + e-mail se configurado) e registra. Usado pela régua e pelo botão manual. */
export async function enviarCobranca(leadId: string, tipo: TipoEnvio, cobrancaId?: string, canais: ('whatsapp' | 'email')[] = ['whatsapp', 'email'], comVencidos = false, simular = false) {
  const c = await contexto(leadId, cobrancaId, tipo)
  // 06/11/2026 (usuário): lembrete pedido no painel (Enviar link / Lembrar todos) só sai com MENOS de 7 dias para o
  // vencimento; antes disso fica retido, com a observação do motivo (a régua automática segue com o D-3 dela)
  if (tipo === 'lembrete' && comVencidos && c.cobrancaId) {
    const dias = Number((await pool.query(`SELECT vencimento - current_date AS d FROM financeiro_cobrancas WHERE id = $1`, [c.cobrancaId])).rows[0]?.d ?? 0)
    if (dias >= 7) {
      const obs = `Não enviado: faltam ${dias} dias para o vencimento (${c.venc}). O lembrete só sai quando faltar menos de 7 dias.`
      await registrar(c, tipo, 'retido', '', obs, false, obs)
      return { leadId, tipo, envios: [{ canal: 'retido', ok: false, erro: obs }] }
    }
  }
  if (comVencidos) c.vencidos = await boletosVencidos(leadId, c.cobrancaId)
  const out: { canal: string; ok: boolean; erro?: string }[] = []
  if (c.pix) c.pixRotulo = await rotuloPix(c.pix)
  const { corpo, assunto, pixAuto } = montar(tipo, c)
  const cartao = await opcaoCartao(leadId, simular)
  if (simular) { const p = partesWhats(corpo, c, pixAuto); if (cartao) p.push(cartao); return { leadId, tipo, envios: [], partes: p } }
  if (whatsConfigurado() && canais.includes('whatsapp')) {
    const partes = partesWhats(corpo, c, pixAuto)
    if (cartao) partes.push(cartao)
    const log = partes.join('\n\n')
    try {
      const dest = await sairWhats(c.whatsapp, partes, c.empresaId, c.empresa, tipo)
      await registrar(c, tipo, 'whatsapp', dest, log, true); out.push({ canal: 'whatsapp', ok: true })
    }
    catch (e) { const erro = (e as Error).message; await registrar(c, tipo, 'whatsapp', c.whatsapp, log, false, erro); out.push({ canal: 'whatsapp', ok: false, erro }) }
  }
  if (emailConfigurado() && c.email && canais.includes('email')) {
    const corpoMail = corpoEmail(cartao ? `${corpo}\n\n${cartao}` : corpo, c, pixAuto)
    try { await enviarEmail(c.email, assunto, corpoMail.html, corpoMail.text); await registrar(c, tipo, 'email', c.email, corpoMail.text, true); out.push({ canal: 'email', ok: true }) }
    catch (e) { const erro = (e as Error).message; await registrar(c, tipo, 'email', c.email, corpoMail.text, false, erro); out.push({ canal: 'email', ok: false, erro }) }
  }
  emitCrmChange()
  return { leadId, tipo, envios: out }
}

// ── Régua automática (rodar 1x por dia, seg–sáb, em horário comercial) ───────
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 28/11/2026 (usuário): CRONOGRAMA DE COBRANÇA
//   D-5 boleto (PIX + boleto) · D0 lembrete p/ quem não pagou · D+2 lembrete gentil · D+5 acompanhamento
//   D+10 cobrança firme · D+30 aviso de consequências · D+60 notificação final
// Regra do usuário: vale SEMPRE o vencimento em aberto mais antigo do cliente (quem tem atraso segue a etapa do mais antigo; o lembrete D0 do mês não vai).
// Atraso conta do VENCIMENTO ORIGINAL (mês da competência + dia do honorário), não do link de atraso reemitido.
// Domingo não envia: na segunda saem também as etapas que caíram no domingo. Máx. 1 mensagem de atraso por cliente por dia
// (vale a etapa mais pesada). D-5/D0 não vão para quem paga no cartão recorrente ou no Pix Automático (débito automático).
// Relatório das etapas a partir de D+5 vai para o Erviton no WhatsApp ao fim da rotina.
export const CRONOGRAMA: { dias: number; rotulo: string; tipo?: TipoEnvio; modelo?: number }[] = [
  { dias: -5, rotulo: 'Boleto (5 dias antes)', tipo: 'disponivel' },
  { dias: 0, rotulo: 'Lembrete no vencimento', tipo: 'vencimento' },
  { dias: 2, rotulo: 'Lembrete gentil (2 dias)', modelo: 1 },
  { dias: 5, rotulo: 'Acompanhamento (5 dias)', modelo: 2 },
  { dias: 10, rotulo: 'Cobrança firme (10 dias)', modelo: 3 },
  { dias: 30, rotulo: 'Aviso de consequências (30 dias)', modelo: 4 },
  { dias: 60, rotulo: 'Notificação final (60 dias)', modelo: 5 },
]
const RELATORIO_FONE = process.env.REGUA_RELATORIO_FONE || '5548998666438' // Erviton
const tipoEtapa = (e: { dias: number; modelo?: number; tipo?: TipoEnvio }) => e.tipo ?? `cobranca_${e.modelo}_d${e.dias}`

// vencimento original da cobrança (o link de atraso troca o vencimento do boleto)
const VENC_ORIG = `CASE WHEN l.honorario_vencimento IS NULL THEN fc.vencimento ELSE LEAST(fc.vencimento,
    (date_trunc('month', fc.competencia)::date + (LEAST(extract(day FROM l.honorario_vencimento)::int,
      extract(day FROM (date_trunc('month', fc.competencia) + interval '1 month - 1 day'))::int) - 1))) END`

// 28/11/2026 (usuário: "feriados devem ser pulados"): feriados nacionais + Carnaval e Corpus Christi.
// No dia útil seguinte saem também as etapas dos dias pulados (domingo/feriado).
const ymdLocal = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
function pascoa(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, mes - 1, dia)
}
export function ehFeriado(x: Date) {
  const y = x.getFullYear(), md = ymdLocal(x).slice(5)
  if (['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].includes(md)) return true
  const p = pascoa(y), rel = (n: number) => { const t = new Date(p); t.setDate(t.getDate() + n); return ymdLocal(t) }
  return [rel(-48), rel(-47), rel(-2), rel(60)].includes(ymdLocal(x)) // Carnaval (seg/ter), Sexta-feira Santa, Corpus Christi
}
const diaUtil = (x: Date) => x.getDay() !== 0 && !ehFeriado(x)

type EnvioRegua = { leadId: string; empresa: string; tipo: string; etapa: string; dias: number; venc: string; valor: number; ok: boolean; erro?: string }

export async function rodarRegua(opts: { hoje?: Date; intervaloMs?: [number, number]; dryRun?: boolean; semRelatorio?: boolean } = {}) {
  const hoje = opts.hoje ?? new Date()
  const dow = hoje.getDay(), hora = hoje.getHours()
  if (!opts.dryRun && (dow === 0 || hora < 8 || hora >= 18)) return { pulado: 'fora do horário comercial', enviados: [] }
  if (!diaUtil(hoje)) return { pulado: 'domingo/feriado — as etapas saem no próximo dia útil', enviados: [] }
  const d = (n: number) => { const x = new Date(hoje); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
  // dias cobertos por esta rodada: hoje + os dias pulados desde o último dia útil (domingo/feriados)
  const cobertos = [0]
  for (let n = 1; n <= 7; n++) { const x = new Date(hoje); x.setDate(x.getDate() - n); if (diaUtil(x)) break; cobertos.push(n) }
  const datas = (dias: number) => cobertos.map(n => d(-dias - n))
  const enviados: EnvioRegua[] = []
  const prometidos = opts.dryRun ? [] : await processarPrazosPrometidos().catch(e => [{ leadId: '', empresa: '', ok: false, erro: (e as Error).message }])
  const [min, max] = opts.intervaloMs ?? [60000, 90000]
  let primeiro = true
  const pausa = async () => { if (!primeiro && !opts.dryRun) await sleep(min + Math.random() * (max - min)); primeiro = false }

  const atrasoHoje = new Set<string>()
  // ── D+2 em diante: modelos de cobrança (sem link), por cliente — a etapa mais pesada do dia ──
  for (const e of CRONOGRAMA.filter(x => x.modelo).sort((a, b) => b.dias - a.dias)) {
    const tipo = tipoEtapa(e)
    const r = await pool.query(
      // 28/11/2026 (usuário: "a regra é sempre considerar o vencimento mais antigo"): a etapa do cliente sai do honorário em aberto MAIS ANTIGO
      `SELECT * FROM (
         SELECT DISTINCT ON (fc.lead_id) fc.id AS cobranca_id, fc.lead_id, COALESCE(c.emp_nome, l.nome) AS empresa, fc.valor,
                (${VENC_ORIG}) AS venc_orig
           FROM financeiro_cobrancas fc
           JOIN leads l ON l.id = fc.lead_id
           LEFT JOIN clientes c ON c.lead_id = l.id
          WHERE fc.status IN ('PENDING','OVERDUE') AND fc.tipo = 'honorario'
            AND COALESCE(l.contabilidade, 'atuan') <> 'nauta'
            AND COALESCE(c.situacao, 'ativo') <> 'inativo'
          ORDER BY fc.lead_id, (${VENC_ORIG}), fc.vencimento) x
        WHERE x.venc_orig = ANY($1::date[])
          AND NOT EXISTS (SELECT 1 FROM cobranca_envios ce WHERE ce.cobranca_id = x.cobranca_id AND ce.ok = true AND ce.tipo = $2)
        ORDER BY empresa`, [datas(e.dias), tipo]
    )
    for (const row of r.rows) {
      const lead = String(row.lead_id)
      const vo = row.venc_orig instanceof Date ? row.venc_orig.toLocaleDateString('pt-BR') : dataBR(String(row.venc_orig).slice(0, 10))
      const base = { leadId: lead, empresa: row.empresa, tipo, etapa: e.rotulo, dias: e.dias, venc: vo, valor: Number(row.valor || 0) }
      if (atrasoHoje.has(lead)) { enviados.push({ ...base, ok: false, erro: 'pulado: já recebeu etapa mais pesada hoje' }); continue }
      atrasoHoje.add(lead)
      if (opts.dryRun) { enviados.push({ ...base, ok: true }); continue }
      await pausa()
      try {
        const res = await enviarCobrancaManual(lead, e.modelo as number, { cobrancaId: row.cobranca_id, tipo })
        const w = res.envios.find(x => x.canal === 'whatsapp') ?? res.envios[0]
        enviados.push({ ...base, ok: !!w?.ok, erro: w?.erro })
      } catch (err) { enviados.push({ ...base, ok: false, erro: (err as Error).message }) }
    }
  }

  // ── D-5 e D0: boleto/lembrete com PIX e boleto, por cobrança ──
  for (const e of CRONOGRAMA.filter(x => x.tipo)) {
    const r = await pool.query(
      `SELECT fc.id AS cobranca_id, fc.lead_id, COALESCE(c.emp_nome, l.nome) AS empresa, to_char(fc.vencimento,'DD/MM/YYYY') AS venc, fc.valor
         FROM financeiro_cobrancas fc
         JOIN leads l ON l.id = fc.lead_id
         LEFT JOIN clientes c ON c.lead_id = l.id
        WHERE fc.status = 'PENDING' AND fc.tipo = 'honorario' AND fc.vencimento = ANY($1::date[])
          AND to_char(fc.competencia, 'YYYY-MM') = to_char(fc.vencimento, 'YYYY-MM') -- link de atraso não entra
          AND COALESCE(fc.billing_type, '') <> 'CREDIT_CARD'
          AND COALESCE(l.pix_automatico_ativo, false) = false
          AND COALESCE(l.contabilidade, 'atuan') <> 'nauta'
          AND COALESCE(c.situacao, 'ativo') <> 'inativo'
          AND NOT EXISTS (SELECT 1 FROM cobranca_envios ce WHERE ce.cobranca_id = fc.id AND ce.ok = true
                            AND (ce.tipo = $2 OR ($2 = 'disponivel' AND ce.tipo = 'lembrete')))
          AND ($2 <> 'vencimento' OR NOT EXISTS (SELECT 1 FROM financeiro_cobrancas o WHERE o.lead_id = fc.lead_id AND o.tipo = 'honorario'
                            AND o.status IN ('PENDING','OVERDUE') AND o.id <> fc.id AND o.competencia < fc.competencia)) -- vale o vencimento mais antigo
        ORDER BY empresa`, [datas(e.dias), e.tipo]
    )
    for (const row of r.rows) {
      const base = { leadId: row.lead_id, empresa: row.empresa, tipo: e.tipo as string, etapa: e.rotulo, dias: e.dias, venc: row.venc, valor: Number(row.valor || 0) }
      // quem recebeu mensagem de atraso hoje não recebe também o lembrete do vencimento (o boleto D-5 vai sempre)
      if (e.tipo === 'vencimento' && atrasoHoje.has(String(row.lead_id))) { enviados.push({ ...base, ok: false, erro: 'pulado: já recebeu cobrança de atraso hoje' }); continue }
      if (opts.dryRun) { enviados.push({ ...base, ok: true }); continue }
      await pausa()
      try {
        const res = await enviarCobranca(row.lead_id, e.tipo as TipoEnvio, row.cobranca_id, undefined, true) // com todos os débitos
        const w = res.envios.find(x => x.canal === 'whatsapp') ?? res.envios[0]
        enviados.push({ ...base, ok: !!w?.ok, erro: w?.erro ?? (res.envios.length ? undefined : 'sem WhatsApp/e-mail') })
      } catch (err) { enviados.push({ ...base, ok: false, erro: (err as Error).message }) }
    }
  }

  let relatorio: { ok: boolean; erro?: string } | null = null
  if (!opts.dryRun && !opts.semRelatorio) relatorio = await relatorioRegua(d(0), enviados).catch(e => ({ ok: false, erro: (e as Error).message }))
  return { data: d(0), enviados, prometidos, relatorio }
}

// Relatório para o Erviton: etapas a partir de D+5 (acompanhamento, firme, notificação final)
async function relatorioRegua(dia: string, enviados: EnvioRegua[]) {
  const itens = enviados.filter(x => x.dias >= 5)
  if (!itens.length || !whatsConfigurado()) return null
  const linhas = [`📊 *Régua de cobrança — ${dataBR(dia)}*`, `Etapas a partir de 5 dias de atraso`, '']
  for (const e of CRONOGRAMA.filter(x => x.dias >= 5).sort((a, b) => a.dias - b.dias)) {
    const g = itens.filter(x => x.dias === e.dias)
    if (!g.length) continue
    linhas.push(`*${e.rotulo}* — ${g.filter(x => x.ok).length} enviada(s)`)
    for (const x of g) linhas.push(`${x.ok ? '✅' : x.erro?.startsWith('pulado') ? '⏭️' : '❌'} ${x.empresa} · venc. ${x.venc} · ${brl(x.valor)}${x.ok ? '' : ` — ${x.erro || 'falhou'}`}`)
    linhas.push('')
  }
  const total = itens.filter(x => x.ok).reduce((t, x) => t + x.valor, 0)
  linhas.push(`Total cobrado nessas etapas: *${brl(total)}*`)
  await sairWhats(RELATORIO_FONE, [linhas.join('\n').trim()], null, 'Relatório da régua (Erviton)', 'relatorio')
  return { ok: true }
}

// ── Disparo "fatura disponível" ──────────────────────────────────────────────
// Avisa, uma única vez por cobrança, todas as faturas Asaas pendentes que vencem de amanhã
// até `ate`. Roda em segundo plano (pode levar ~1h com o intervalo de proteção do chip);
// o progresso fica em cobranca_envios. Trava em memória evita dois disparos simultâneos.
let disparoEmAndamento: { inicio: string; total: number; feitos: number } | null = null
export const statusDisparo = () => disparoEmAndamento

export async function alvosDisponivel(ate: string) {
  const r = await pool.query(
    `SELECT fc.id AS cobranca_id, fc.lead_id, COALESCE(c.emp_nome, l.nome) AS empresa, to_char(fc.vencimento,'YYYY-MM-DD') AS vencimento, fc.valor
       FROM financeiro_cobrancas fc
       JOIN leads l ON l.id = fc.lead_id
       LEFT JOIN clientes c ON c.lead_id = l.id
      WHERE fc.status = 'PENDING' AND fc.tipo = 'honorario' AND fc.vencimento > current_date AND fc.vencimento <= $1::date
        AND to_char(fc.competencia, 'YYYY-MM') = to_char(fc.vencimento, 'YYYY-MM') -- link de atraso não entra
        AND COALESCE(l.pix_automatico_ativo, false) = false
        AND COALESCE(l.contabilidade, 'atuan') <> 'nauta'
        AND COALESCE(c.situacao, 'ativo') <> 'inativo'
        AND NOT EXISTS (SELECT 1 FROM cobranca_envios e WHERE e.cobranca_id = fc.id AND e.ok = true)
      ORDER BY empresa`, [ate]
  )
  return r.rows as { cobranca_id: string; lead_id: string; empresa: string; vencimento: string; valor: number }[]
}

export async function dispararDisponiveis(ate: string, intervaloMs: [number, number] = [75000, 120000]) {
  if (disparoEmAndamento) throw new Error('Já existe um disparo em andamento')
  const alvos = await alvosDisponivel(ate)
  disparoEmAndamento = { inicio: new Date().toISOString(), total: alvos.length, feitos: 0 }
  void (async () => {
    try {
      for (let i = 0; i < alvos.length; i++) {
        const h = new Date().getHours()
        if (h >= 19) break // não invade a noite; o restante sai no próximo disparo/régua
        try { await enviarCobranca(alvos[i].lead_id, 'disponivel', alvos[i].cobranca_id) } catch { /* registrado em cobranca_envios */ }
        disparoEmAndamento!.feitos = i + 1
        if (i < alvos.length - 1) await sleep(intervaloMs[0] + Math.random() * (intervaloMs[1] - intervaloMs[0]))
      }
    } finally { disparoEmAndamento = null }
  })()
  return { iniciado: true, total: alvos.length, empresas: alvos.map(a => `${a.empresa} (${a.vencimento})`) }
}

export async function listEnvios(leadId: string) {
  const r = await pool.query(
    `SELECT id, tipo, canal, destino, mensagem, ok, erro, to_char(criado_em,'YYYY-MM-DD"T"HH24:MI:SS') AS criado_em
       FROM cobranca_envios WHERE lead_id = $1 ORDER BY criado_em DESC LIMIT 50`, [leadId]
  )
  return r.rows
}

// Último envio por lead (para a tela de Faturamento)
export async function resumoEnvios(empresaId: string) {
  const r = await pool.query(
    `SELECT DISTINCT ON (lead_id) lead_id, tipo, canal, ok, to_char(criado_em,'YYYY-MM-DD') AS data
       FROM cobranca_envios WHERE lead_id IN (SELECT id FROM leads WHERE empresa_id = $1)
      ORDER BY lead_id, criado_em DESC`, [empresaId]
  )
  const map: Record<string, { tipo: string; canal: string; ok: boolean; data: string }> = {}
  for (const row of r.rows) map[String(row.lead_id)] = { tipo: row.tipo, canal: row.canal, ok: !!row.ok, data: row.data }
  return map
}

// ── Cobrança manual (botão "Cobrar" / "Cobrar todos") ───────────────────────
// Mensagem escolhida entre 5 modelos (leve → notificação final), SEM link de pagamento.
// No máximo 1 por cliente por dia (registrada em cobranca_envios com tipo 'cobranca_N').
export async function cobradosHoje(empresaId: string): Promise<string[]> {
  const r = await pool.query(
    `SELECT DISTINCT lead_id FROM cobranca_envios
      WHERE tipo LIKE 'cobranca\\_%' AND ok = true AND criado_em::date = current_date
        AND lead_id IN (SELECT id FROM leads WHERE empresa_id = $1)`, [empresaId]
  )
  return r.rows.map(x => String(x.lead_id))
}

export async function enviarCobrancaManual(leadId: string, modeloId: number, opts: { cobrancaId?: string; tipo?: string; simular?: boolean } = {}) {
  const modelo = MODELOS_COBRANCA.find(m => m.id === modeloId)
  if (!modelo) throw new Error('Modelo de mensagem inválido')
  const ja = await pool.query(
    `SELECT 1 FROM cobranca_envios WHERE lead_id = $1 AND tipo LIKE 'cobranca\\_%' AND ok = true AND criado_em::date = current_date LIMIT 1`, [leadId]
  )
  if (ja.rows[0] && !opts.simular) throw new Error('Este cliente já foi cobrado hoje')
  const l = (await pool.query(
    `SELECT l.nome, l.whatsapp, l.email, l.valor_honorario, l.empresa_id, to_char(l.honorario_vencimento,'YYYY-MM-DD') AS v1,
            l.fin_resp_nome, l.fin_resp_email, l.fin_resp_whatsapp, c.emp_nome, c.cli_nome_completo, c.emp_telefone, c.emp_email
       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [leadId]
  )).rows[0]
  if (!l) throw new Error('Cliente não encontrado')
  const pagos = new Set((await pool.query(
    `SELECT to_char(competencia,'YYYY-MM') AS c FROM financeiro_pagamentos WHERE lead_id = $1 AND pago_em IS NOT NULL`, [leadId]
  )).rows.map(x => String(x.c)))
  const st = l.v1 ? calcStatusFinanceiro(l.v1, pagos) : null
  const meses = Math.max(1, st?.mesesAtraso ?? 1)
  const pv = st?.proximoVencimento
  const venc = pv ? `${String(pv.getDate()).padStart(2, '0')}/${String(pv.getMonth() + 1).padStart(2, '0')}/${pv.getFullYear()}` : '—'
  // 28/11/2026 (usuário: "os lembretes sempre citem todos os débitos"): lista cada honorário em aberto (vencimento original) e o total
  const debitos = (await pool.query(
    `SELECT to_char(v,'DD/MM/YYYY') AS v, (v < current_date) AS vencido, valor FROM (
       SELECT (${VENC_ORIG}) AS v, fc.valor FROM financeiro_cobrancas fc JOIN leads l ON l.id = fc.lead_id
        WHERE fc.lead_id = $1 AND fc.tipo = 'honorario' AND fc.status IN ('PENDING','OVERDUE')) x
      WHERE v <= current_date + 5 ORDER BY v`, [leadId]
  )).rows as { v: string; vencido: boolean; valor: string }[]
  const vencidosDeb = debitos.filter(x => x.vencido)
  let texto = preencherModelo(modelo.texto, {
    nome: primeiroNome(l.fin_resp_nome || l.cli_nome_completo || l.nome), empresa: l.emp_nome || l.nome,
    valor: vencidosDeb.length ? brl(vencidosDeb.reduce((t, x) => t + Number(x.valor || 0), 0)) : brl(Number(l.valor_honorario || 0) * meses),
    venc: vencidosDeb[0]?.v ?? venc, meses,
  })
  if (debitos.length) {
    const bloco = ['📋 *Débitos em aberto:*',
      ...debitos.map(x => `• ${x.vencido ? 'Venceu' : 'Vence'} em *${x.v}* · *${brl(Number(x.valor || 0))}*`),
      `*Total: ${brl(debitos.reduce((t, x) => t + Number(x.valor || 0), 0))}*`].join('\n')
    const ps = texto.split('\n\n')
    ps.splice(Math.max(1, ps.length - 1), 0, bloco) // antes da pergunta final
    texto = ps.join('\n\n')
  }
  const cartao = await opcaoCartao(leadId, !!opts.simular)
  if (opts.simular) return { leadId, modelo: modelo.id, envios: [] as { canal: string; ok: boolean; erro?: string }[], partes: cartao ? [texto, cartao] : [texto] }
  const whatsapp = soDigitos(l.fin_resp_whatsapp || l.whatsapp || l.emp_telefone)
  const email = l.fin_resp_email || l.emp_email || l.email || ''
  const tipo = opts.tipo ?? `cobranca_${modelo.id}` // régua: cobranca_N_dK (etapa do cronograma)
  const reg = (canal: string, destino: string, ok: boolean, erro?: string) => pool.query(
    `INSERT INTO cobranca_envios (empresa_id, lead_id, cobranca_id, tipo, canal, destino, mensagem, ok, erro) VALUES ($1,$2,$9,$3,$4,$5,$6,$7,$8)`,
    [l.empresa_id, leadId, tipo, canal, destino, texto, ok, erro ?? null, opts.cobrancaId ?? null]
  )
  const out: { canal: string; ok: boolean; erro?: string }[] = []
  if (whatsConfigurado() && whatsapp) {
    try { const dest = await sairWhats(whatsapp, cartao ? [texto, cartao] : [texto], l.empresa_id, l.emp_nome || l.nome, tipo); await reg('whatsapp', dest, true); out.push({ canal: 'whatsapp', ok: true }) }
    catch (e) { const erro = (e as Error).message; await reg('whatsapp', whatsapp, false, erro); out.push({ canal: 'whatsapp', ok: false, erro }) }
  }
  if (emailConfigurado() && email) {
    const limpo = (cartao ? `${texto}\n\n${cartao}` : texto).replace(/\*/g, '')
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1e293b;line-height:1.55;white-space:pre-line">${escHtml(limpo)}</div>`
    try { await enviarEmail(email, `Honorário em aberto — ${l.emp_nome || l.nome}`, html, limpo); await reg('email', email, true); out.push({ canal: 'email', ok: true }) }
    catch (e) { const erro = (e as Error).message; await reg('email', email, false, erro); out.push({ canal: 'email', ok: false, erro }) }
  }
  if (!out.length) throw new Error('Cliente sem WhatsApp e sem e-mail para cobrança')
  emitCrmChange()
  return { leadId, modelo: modelo.id, envios: out }
}

// Aba "Vencem em <mês>": lembrete (texto da régua + PIX e boleto do mês), no máximo 1 por cliente por dia.
export async function lembradosHoje(empresaId: string): Promise<string[]> {
  const r = await pool.query(
    `SELECT DISTINCT lead_id FROM cobranca_envios
      WHERE tipo = 'lembrete' AND ok = true AND criado_em::date = current_date
        AND lead_id IN (SELECT id FROM leads WHERE empresa_id = $1)`, [empresaId]
  )
  return r.rows.map(x => String(x.lead_id))
}
// Último lembrete de cada lead (dia mais recente) e o resultado em cada canal naquele dia — coluna "Lembrete" da aba A vencer (06/11/2026)
export async function ultimosLembretes(empresaId: string): Promise<Record<string, { quando: string; whats: boolean | null; email: boolean | null; retido?: string | null }>> {
  const r = await pool.query(
    `WITH u AS (SELECT lead_id, max(criado_em::date) AS d FROM cobranca_envios
                 WHERE tipo = 'lembrete' AND lead_id IN (SELECT id FROM leads WHERE empresa_id = $1) GROUP BY lead_id)
     SELECT u.lead_id, to_char(max(e.criado_em), 'YYYY-MM-DD"T"HH24:MI:SS') AS quando,
            bool_or(e.ok) FILTER (WHERE e.canal = 'whatsapp') AS whats, bool_or(e.ok) FILTER (WHERE e.canal = 'email') AS email,
            (array_agg(e.erro ORDER BY e.criado_em DESC) FILTER (WHERE e.canal = 'retido'))[1] AS retido
       FROM u JOIN cobranca_envios e ON e.lead_id = u.lead_id AND e.tipo = 'lembrete' AND e.criado_em::date = u.d
      GROUP BY u.lead_id`, [empresaId]
  )
  const out: Record<string, { quando: string; whats: boolean | null; email: boolean | null; retido?: string | null }> = {}
  for (const x of r.rows) out[String(x.lead_id)] = { quando: String(x.quando), whats: x.whats, email: x.email, retido: x.retido }
  return out
}
export async function enviarLembrete(leadId: string, cobrancaId?: string) {
  const ja = await pool.query(
    `SELECT 1 FROM cobranca_envios WHERE lead_id = $1 AND tipo = 'lembrete' AND ok = true AND criado_em::date = current_date LIMIT 1`, [leadId]
  )
  if (ja.rows[0]) throw new Error('Este cliente já recebeu o lembrete hoje')
  // 05/11/2026 (usuário): quem tem honorário vencido recebe o aviso e os dois boletos (o vencido e o do mês)
  return enviarCobranca(leadId, 'lembrete', cobrancaId, canaisLembrete(), true)
}
// 06/11/2026 (usuário): "não enviar para o e-mail hoje, somente para o WhatsApp" (o e-mail já saiu em 05/11)
const LEMBRETE_SO_WHATS_ATE = '2026-11-06'
const canaisLembrete = (): ('whatsapp' | 'email')[] =>
  new Date().toLocaleDateString('sv-SE') <= LEMBRETE_SO_WHATS_ATE ? ['whatsapp'] : ['whatsapp', 'email']
// "Lembrar todos": em segundo plano, com intervalo entre clientes (usa o mesmo contador do "Cobrar todos")
// Lembrados hoje só por e-mail (o WhatsApp falhou) — o "Lembrar todos" reenvia só o WhatsApp para eles (05/11/2026)
export async function lembradosSoEmailHoje(empresaId: string): Promise<{ leadId: string; cobrancaId?: string }[]> {
  const r = await pool.query(
    `SELECT DISTINCT ON (e.lead_id) e.lead_id, e.cobranca_id FROM cobranca_envios e
      WHERE e.tipo = 'lembrete' AND e.canal = 'email' AND e.ok AND e.criado_em::date = current_date
        AND e.lead_id IN (SELECT id FROM leads WHERE empresa_id = $1)
        AND NOT EXISTS (SELECT 1 FROM cobranca_envios w WHERE w.lead_id = e.lead_id AND w.tipo = 'lembrete' AND w.canal = 'whatsapp' AND w.ok AND w.criado_em::date = current_date)
      ORDER BY e.lead_id, e.criado_em DESC`, [empresaId]
  )
  return r.rows.map(x => ({ leadId: String(x.lead_id), cobrancaId: x.cobranca_id ? String(x.cobranca_id) : undefined }))
}
export async function lembrarTodos(alvos: { leadId: string; cobrancaId?: string; soWhats?: boolean }[], intervaloMs: [number, number] = [60000, 100000]) {
  if (cobrancaEmMassa) throw new Error('Já existe um envio em massa em andamento')
  cobrancaEmMassa = { total: alvos.length, feitos: 0, inicio: new Date().toISOString() }
  void (async () => {
    try {
      for (let i = 0; i < alvos.length; i++) {
        if (new Date().getHours() >= 19) break
        let retido = false
        try {
          const a = alvos[i]
          const r = a.soWhats ? await enviarCobranca(a.leadId, 'lembrete', a.cobrancaId, ['whatsapp'], true) : await enviarLembrete(a.leadId, a.cobrancaId)
          retido = r.envios.every(e => e.canal === 'retido')
        } catch { /* já lembrado hoje / sem contato: segue */ }
        cobrancaEmMassa!.feitos = i + 1
        // retido (regra dos 7 dias) não saiu nada: não precisa esperar o intervalo de proteção do chip
        if (!retido && i < alvos.length - 1) await sleep(intervaloMs[0] + Math.random() * (intervaloMs[1] - intervaloMs[0]))
      }
    } finally { cobrancaEmMassa = null }
  })()
  return { iniciado: true, total: alvos.length }
}

// "Cobrar todos": envia o modelo escolhido para os clientes em atraso ainda não cobrados hoje.
// Em segundo plano, com intervalo entre clientes (proteção do chip).
let cobrancaEmMassa: { total: number; feitos: number; inicio: string } | null = null
export const statusCobrancaEmMassa = () => cobrancaEmMassa
export async function cobrarTodos(leadIds: string[], modeloId: number, intervaloMs: [number, number] = [60000, 100000]) {
  if (cobrancaEmMassa) throw new Error('Já existe uma cobrança em massa em andamento')
  if (!MODELOS_COBRANCA.some(m => m.id === modeloId)) throw new Error('Modelo de mensagem inválido')
  const alvos = [...new Set(leadIds)]
  cobrancaEmMassa = { total: alvos.length, feitos: 0, inicio: new Date().toISOString() }
  void (async () => {
    try {
      for (let i = 0; i < alvos.length; i++) {
        if (new Date().getHours() >= 19) break
        try { await enviarCobrancaManual(alvos[i], modeloId) } catch { /* já cobrado hoje / sem contato: segue */ }
        cobrancaEmMassa!.feitos = i + 1
        if (i < alvos.length - 1) await sleep(intervaloMs[0] + Math.random() * (intervaloMs[1] - intervaloMs[0]))
      }
    } finally { cobrancaEmMassa = null }
  })()
  return { iniciado: true, total: alvos.length }
}

// Envia ao cliente a cobrança de um serviço avulso (WhatsApp + e-mail, com PIX e boleto)
export async function enviarServicoAvulso(leadId: string, cobrancaId: string) {
  const l = (await pool.query(
    `SELECT l.nome, l.whatsapp, l.email, l.empresa_id, l.fin_resp_nome, l.fin_resp_email, l.fin_resp_whatsapp,
            c.emp_nome, c.cli_nome_completo, c.emp_telefone, c.emp_email
       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [leadId]
  )).rows[0]
  const cob = (await pool.query(
    `SELECT id, asaas_payment_id, servico, valor, to_char(vencimento,'YYYY-MM-DD') AS vencimento, invoice_url FROM financeiro_cobrancas WHERE id = $1 AND lead_id = $2`, [cobrancaId, leadId]
  )).rows[0]
  if (!l || !cob) throw new Error('Cobrança não encontrada')
  let pix = ''
  if (cob.asaas_payment_id) { try { pix = await pixDaCobranca(cob.asaas_payment_id) } catch { /* sem pix */ } }
  const pixRotulo = pix ? await rotuloPix(pix) : ''
  const nome = primeiroNome(l.fin_resp_nome || l.cli_nome_completo || l.nome)
  const corpo = `${saudacao()} ${nome}!!!\n\nSegue a cobrança do serviço *${cob.servico}* prestado para a *${l.emp_nome || l.nome}* 😊\n\nVencimento: *${dataBR(cob.vencimento)}* 📅\nValor: *${brl(Number(cob.valor))}* 💰\n\nAbaixo a chave PIX e o boleto para pagar como preferir!\n\nQualquer dúvida estamos à disposição.`
  const whatsapp = soDigitos(l.fin_resp_whatsapp || l.whatsapp || l.emp_telefone)
  const email = l.fin_resp_email || l.emp_email || l.email || ''
  const reg = (canal: string, destino: string, mensagem: string, ok: boolean, erro?: string) => pool.query(
    `INSERT INTO cobranca_envios (empresa_id, lead_id, cobranca_id, tipo, canal, destino, mensagem, ok, erro) VALUES ($1,$2,$3,'avulso',$4,$5,$6,$7,$8)`,
    [l.empresa_id, leadId, cob.id, canal, destino, mensagem, ok, erro ?? null]
  )
  const out: { canal: string; ok: boolean; erro?: string }[] = []
  if (whatsConfigurado() && whatsapp) {
    const partes = [corpo, ...(pix ? [pixRotulo, pix].filter(Boolean) : []), ...(cob.invoice_url ? [`📄 Boleto: ${cob.invoice_url}`] : [])]
    try { const dest = await sairWhats(whatsapp, partes, l.empresa_id, l.emp_nome || l.nome, 'avulso'); await reg('whatsapp', dest, partes.join('\n\n'), true); out.push({ canal: 'whatsapp', ok: true }) }
    catch (e) { const erro = (e as Error).message; await reg('whatsapp', whatsapp, partes.join('\n\n'), false, erro); out.push({ canal: 'whatsapp', ok: false, erro }) }
  }
  if (emailConfigurado() && email) {
    const c = { pix, pixRotulo, link: cob.invoice_url || '' } as unknown as Ctx
    const m = corpoEmail(corpo, c, false)
    try { await enviarEmail(email, `Cobrança de serviço — ${cob.servico}`, m.html, m.text); await reg('email', email, m.text, true); out.push({ canal: 'email', ok: true }) }
    catch (e) { const erro = (e as Error).message; await reg('email', email, m.text, false, erro); out.push({ canal: 'email', ok: false, erro }) }
  }
  emitCrmChange()
  return { envios: out }
}

// ── Prazo prometido (acionamento na tela de Cobrança) ───────────────────────
// No dia do prazo (ou no 1º dia de régua depois, até 7 dias), se o cliente continua em atraso:
// atualiza o boleto do mês em aberto com multa + juros até hoje, vencendo hoje, e envia
// "Conforme combinado, segue para pagamento" (WhatsApp + e-mail, com PIX e boleto). 1 envio por prazo.
export async function processarPrazosPrometidos() {
  const r = await pool.query(
    `SELECT DISTINCT ON (e.lead_id) e.id, e.lead_id, COALESCE(c.emp_nome, l.nome) AS empresa, COALESCE(l.contabilidade, 'atuan') AS contab,
            to_char(l.honorario_vencimento,'YYYY-MM-DD') AS v1
       FROM financeiro_eventos e JOIN leads l ON l.id = e.lead_id LEFT JOIN clientes c ON c.lead_id = l.id
      WHERE e.prazo_pagamento IS NOT NULL AND e.prazo_enviado_em IS NULL
        AND e.prazo_pagamento <= current_date AND e.prazo_pagamento >= current_date - 7
      ORDER BY e.lead_id, e.prazo_pagamento DESC, e.criado_em DESC`
  )
  const out: { leadId: string; empresa: string; ok: boolean; erro?: string }[] = []
  for (const row of r.rows) {
    const marcar = () => pool.query(`UPDATE financeiro_eventos SET prazo_enviado_em = now() WHERE lead_id = $1 AND prazo_pagamento IS NOT NULL AND prazo_enviado_em IS NULL AND prazo_pagamento <= current_date`, [row.lead_id])
    try {
      if (row.contab === 'nauta') { await marcar(); continue } // Nauta: cobrança manual
      const pagos = new Set((await pool.query(`SELECT to_char(competencia,'YYYY-MM') AS c FROM financeiro_pagamentos WHERE lead_id = $1 AND pago_em IS NOT NULL`, [row.lead_id])).rows.map(x => String(x.c)))
      const st = row.v1 ? calcStatusFinanceiro(row.v1, pagos) : null
      if (!st || st.status !== 'atrasado') { await marcar(); continue } // já pagou
      const c = await gerarCobrancaAtraso(String(row.lead_id), 0)
      const cob = (await pool.query(`SELECT id FROM financeiro_cobrancas WHERE asaas_payment_id = $1`, [c.asaas_payment_id])).rows[0]
      const res = await enviarCobranca(String(row.lead_id), 'prometido', cob?.id ? String(cob.id) : undefined)
      await marcar()
      const w = res.envios.find(x => x.canal === 'whatsapp') ?? res.envios[0]
      out.push({ leadId: String(row.lead_id), empresa: row.empresa, ok: !!w?.ok, erro: w?.erro })
    } catch (e) { out.push({ leadId: String(row.lead_id), empresa: row.empresa, ok: false, erro: (e as Error).message }) }
    await sleep(45000 + Math.random() * 30000)
  }
  return out
}


// 28/11/2026: link para o cliente cadastrar o cartão de crédito recorrente (WhatsApp + e-mail). Só sai quando alguém clica no botão.
export async function enviarLinkCartao(leadId: string, link: string, vencimento: string | null, valor: number | null) {
  const c = await contexto(leadId)
  const valorTxt = valor ? valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''
  const corpo = `${saudacao()} ${c.nome}! 😊\n\nAtivamos para a *${c.empresa}* o pagamento do honorário no *cartão de crédito recorrente*.\n\n` +
    `É só acessar o link abaixo e pagar a próxima mensalidade${vencimento ? ` (vence ${dataBR(vencimento)}${valorTxt ? ', ' + valorTxt : ''})` : ''} com o cartão. ` +
    `O cartão fica salvo e as próximas mensalidades são cobradas nele automaticamente, sem precisar de boleto ou PIX.\n\n` +
    `💳 ${link}\n\nQualquer dúvida, estamos à disposição!`
  const out: { canal: string; ok: boolean; erro?: string }[] = []
  if (whatsConfigurado()) {
    try { const dest = await sairWhats(c.whatsapp, [corpo], c.empresaId, c.empresa, 'cartao'); await registrar(c, 'lembrete', 'whatsapp', dest, corpo, true); out.push({ canal: 'whatsapp', ok: true }) }
    catch (e) { const erro = (e as Error).message; await registrar(c, 'lembrete', 'whatsapp', c.whatsapp, corpo, false, erro); out.push({ canal: 'whatsapp', ok: false, erro }) }
  }
  if (emailConfigurado() && c.email) {
    const html = corpo.replace(/\*([^*]+)\*/g, '<b>$1</b>').replace(/\n/g, '<br>')
    try { await enviarEmail(c.email, `Cartão de crédito recorrente — ${c.empresa}`, html, corpo.replace(/\*/g, '')); await registrar(c, 'lembrete', 'email', c.email, corpo, true); out.push({ canal: 'email', ok: true }) }
    catch (e) { const erro = (e as Error).message; await registrar(c, 'lembrete', 'email', c.email, corpo, false, erro); out.push({ canal: 'email', ok: false, erro }) }
  }
  return { envios: out }
}


// 28/11/2026: cartão recorrente EM LOTE (empresas marcadas na tela). Troca a assinatura de cada uma e, ao ativar, manda o link
// com intervalo de 60–90 s entre mensagens (proteção do chip, igual à régua). Quem já estava no cartão não recebe de novo.
type LoteCartao = { inicio: string; ativar: boolean; total: number; feitos: number; fim?: string
  itens: { leadId: string; empresa: string; ok: boolean; msg: string }[] }
let loteCartao: LoteCartao | null = null
export const statusLoteCartao = () => loteCartao

export function iniciarLoteCartao(leadIds: string[], ativar: boolean, enviarLink: boolean) {
  if (loteCartao && !loteCartao.fim) throw new Error(`Já há um lote em andamento (${loteCartao.feitos}/${loteCartao.total}).`)
  const ids = [...new Set(leadIds.map(String))].filter(Boolean)
  if (!ids.length) throw new Error('Nenhuma empresa marcada.')
  const lote: LoteCartao = { inicio: new Date().toISOString(), ativar, total: ids.length, feitos: 0, itens: [] }
  loteCartao = lote
  ;(async () => {
    let enviouAntes = false
    for (const id of ids) {
      let empresa = id
      try {
        const q = (await pool.query(`SELECT COALESCE(c.emp_nome, l.nome) AS empresa, COALESCE(l.contabilidade,'atuan') AS contab
                                       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [id])).rows[0]
        empresa = q?.empresa || id
        if (!q) throw new Error('cliente não encontrado')
        if (q.contab === 'nauta') throw new Error('Nauta: cobrança manual, fora do Asaas')
        const antes = await getCartaoRecorrente(id)
        if (antes.ativo === ativar) { lote.itens.push({ leadId: id, empresa, ok: true, msg: ativar ? 'já estava no cartão (sem nova mensagem)' : 'já estava em boleto/PIX' }); continue }
        const r = await setCartaoRecorrente(id, ativar)
        if (!ativar) { lote.itens.push({ leadId: id, empresa, ok: true, msg: 'voltou para boleto/PIX' }); continue }
        if (!enviarLink) { lote.itens.push({ leadId: id, empresa, ok: true, msg: 'cartão ativado (sem mensagem)' }); continue }
        if (!r.link) { lote.itens.push({ leadId: id, empresa, ok: true, msg: 'cartão ativado; sem fatura em aberto — link vai na próxima cobrança' }); continue }
        if (enviouAntes) await sleep(60000 + Math.random() * 30000)
        const env = await enviarLinkCartao(id, r.link, r.vencimento, r.valor)
        enviouAntes = true
        const falhas = env.envios.filter(x => !x.ok)
        lote.itens.push({ leadId: id, empresa, ok: !falhas.length && env.envios.length > 0,
          msg: !env.envios.length ? 'cartão ativado, mas sem WhatsApp/e-mail para mandar o link' : falhas.length ? 'cartão ativado; falha: ' + falhas.map(f => `${f.canal} ${f.erro}`).join('; ') : 'cartão ativado e link enviado (' + env.envios.map(x => x.canal).join(' + ') + ')' })
      } catch (e) { lote.itens.push({ leadId: id, empresa, ok: false, msg: (e as Error).message }) }
      finally { lote.feitos++ }
    }
    lote.fim = new Date().toISOString()
  })()
  return lote
}


// 28/11/2026 (usuário): a partir de 01/12/2026 toda cobrança leva a opção de pagamento recorrente no cartão
// (não vai para quem já está no cartão, no Pix Automático ou é da Nauta).
const CARTAO_DESDE = '2026-12-01'
async function opcaoCartao(leadId: string, ignorarData = false): Promise<string> {
  if (!ignorarData && new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }) < CARTAO_DESDE) return ''
  const r = (await pool.query(
    `SELECT COALESCE(l.pix_automatico_ativo, false) AS pa, COALESCE(l.contabilidade, 'atuan') AS contab, l.asaas_subscription_id AS sub,
            (SELECT billing_type FROM financeiro_cobrancas WHERE lead_id = l.id AND tipo = 'honorario' ORDER BY vencimento DESC LIMIT 1) AS bt
       FROM leads l WHERE l.id = $1`, [leadId])).rows[0]
  if (!r || r.pa || r.contab === 'nauta' || !r.sub || r.bt === 'CREDIT_CARD') return ''
  return [
    '💳 *Novidade: pagamento automático no cartão de crédito*',
    'Sem boleto e sem PIX: a mensalidade é cobrada sozinha, todo mês.',
    '',
    '*Como ativar (2 minutos):*',
    '1️⃣ Toque no link abaixo',
    '2️⃣ Toque em *Ativar pagamento automático*',
    '3️⃣ Preencha os dados do cartão e toque em *PAGAR* (a mensalidade do mês é paga na hora)',
    '✅ Pronto! As próximas mensalidades são cobradas automaticamente no cartão.',
    '',
    `👉 ${linkCartao(leadId)}`,
  ].join('\n')
}

// Aviso interno ao Erviton (ex.: cliente ativou o cartão pelo link)
export async function avisarEquipe(texto: string) {
  if (!whatsConfigurado()) return
  await sairWhats(RELATORIO_FONE, [texto], null, 'Aviso financeiro (Erviton)', 'aviso')
}
