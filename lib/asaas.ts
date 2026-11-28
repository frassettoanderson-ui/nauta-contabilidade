import pool from './db'
import { emitCrmChange } from './realtime'
import { calcStatusFinanceiro } from './financeiro-calc'
import { referenciaDe } from './referencia'

// ─── Integração Asaas (cobrança automática dos honorários) ──────────────────
// Cada lead ativo no financeiro vira um "customer" + uma "subscription" mensal no
// Asaas (valor = honorário, vencimento = dia do honorario_vencimento). O Asaas gera
// boleto + PIX todo mês e avisa por webhook; o pagamento recebido vira uma linha em
// financeiro_pagamentos (baixa automática). Ambiente pelo ASAAS_ENV (sandbox|production).

const BASE = () => (process.env.ASAAS_ENV === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3')
export const asaasConfigurado = () => !!process.env.ASAAS_API_KEY
export const asaasAmbiente = () => (process.env.ASAAS_ENV === 'production' ? 'production' : 'sandbox')

export interface AsaasPayment {
  id: string; customer: string; subscription?: string | null
  value: number; netValue?: number | null; dueDate: string; status: string; billingType: string
  invoiceUrl?: string | null; bankSlipUrl?: string | null
  paymentDate?: string | null; clientPaymentDate?: string | null
  externalReference?: string | null; description?: string | null; deleted?: boolean
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.ASAAS_API_KEY
  if (!key) throw new Error('Asaas não configurado (ASAAS_API_KEY)')
  const res = await fetch(`${BASE()}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', accept: 'application/json', access_token: key, ...(init.headers || {}) },
    cache: 'no-store',
  })
  const text = await res.text()
  let body: unknown = null
  try { body = text ? JSON.parse(text) : null } catch { body = text }
  if (!res.ok) {
    const b = body as { errors?: { description?: string }[] } | null
    const msg = b?.errors?.[0]?.description || `Asaas HTTP ${res.status}`
    throw Object.assign(new Error(msg), { status: res.status }) // 13/11/2026: status p/ distinguir "não existe" de falha momentânea
  }
  return body as T
}
// 13/11/2026: só "não existe" (404) autoriza recriar/considerar removido. Lentidão, 429 e 5xx NÃO —
// antes qualquer erro recriava cliente/assinatura (boleto em dobro) ou marcava cancelamento que não aconteceu.
const asaasNaoExiste = (e: unknown) => (e as { status?: number })?.status === 404

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const compOf = (dateStr: string) => `${dateStr.slice(0, 7)}-01` // competência = mês do vencimento

interface LeadBilling {
  id: string; nome: string; email: string | null; whatsapp: string | null
  valor_honorario: number | null; honorario_vencimento: string | null
  asaas_customer_id: string | null; asaas_subscription_id: string | null; empresa_id: string | null
  emp_nome: string | null; emp_cnpj: string | null; cli_cpf: string | null; emp_email: string | null; emp_telefone: string | null
  situacao: string | null; contabilidade: string | null
  fin_resp_email: string | null; fin_resp_whatsapp: string | null
}
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

async function dadosLead(leadId: string): Promise<LeadBilling> {
  const r = await pool.query(
    `SELECT l.id, l.nome, l.email, l.whatsapp, l.valor_honorario, l.honorario_vencimento,
            l.asaas_customer_id, l.asaas_subscription_id, l.empresa_id, l.contabilidade, l.fin_resp_email, l.fin_resp_whatsapp,
            c.emp_nome, c.emp_cnpj, c.cli_cpf, c.emp_email, c.emp_telefone, c.situacao
       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id
      WHERE l.id = $1 LIMIT 1`,
    [leadId]
  )
  if (!r.rows[0]) throw new Error('Lead não encontrado')
  return r.rows[0]
}

// ── Customer ─────────────────────────────────────────────────────────────────
async function ensureCustomer(d: LeadBilling): Promise<string> {
  if (d.asaas_customer_id) {
    try {
      const c = await api<{ deleted?: boolean }>(`/customers/${d.asaas_customer_id}`)
      if (!c?.deleted) return d.asaas_customer_id
    } catch (e) { if (!asaasNaoExiste(e)) throw e /* falha momentânea: não cria outro cliente */ }
  }
  const found = await api<{ data: { id: string }[] }>(`/customers?externalReference=${encodeURIComponent(d.id)}&limit=1`)
  let id = found.data?.[0]?.id
  if (!id) {
    const doc = digits(d.emp_cnpj) || digits(d.cli_cpf)
    if (!doc) throw new Error('Cliente sem CNPJ/CPF no cadastro — necessário para cobrar no Asaas')
    const tel = digits(d.fin_resp_whatsapp || d.emp_telefone || d.whatsapp)
    // e-mail inválido derruba o cadastro no Asaas → só manda o primeiro válido (responsável financeiro primeiro)
    const email = [d.fin_resp_email, d.emp_email, d.email].find(e => e && EMAIL_OK.test(e.trim()))?.trim()
    const c = await api<{ id: string }>('/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: d.emp_nome || d.nome,
        cpfCnpj: doc,
        email: email || undefined,
        mobilePhone: tel.length >= 10 ? tel.slice(-11) : undefined,
        externalReference: d.id,
        notificationDisabled: true, // quem avisa o cliente é a Nauta (WhatsApp/e-mail), não o Asaas
      }),
    })
    id = c.id
  }
  // garante notificações do Asaas desligadas também para clientes já existentes
  try { await api(`/customers/${id}`, { method: 'PUT', body: JSON.stringify({ notificationDisabled: true }) }) } catch { /* ignora */ }
  await pool.query(`UPDATE leads SET asaas_customer_id = $2 WHERE id = $1`, [d.id, id])
  return id
}

// Próximo vencimento a cobrar: primeira competência (a partir do 1º vencimento) ainda
// sem pagamento lançado, com data >= amanhã (o Asaas não aceita vencimento no passado).
async function proximoVencimento(d: LeadBilling): Promise<string> {
  const base = d.honorario_vencimento ? new Date(d.honorario_vencimento) : new Date()
  const dia = base.getDate()
  const pagos = new Set((await pool.query(
    `SELECT to_char(competencia, 'YYYY-MM') AS c FROM financeiro_pagamentos WHERE lead_id = $1`, [d.id]
  )).rows.map(r => String(r.c)))
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
  let cur = new Date(base.getFullYear(), base.getMonth(), 1)
  for (let i = 0; i < 36; i++) {
    const comp = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`
    const venc = new Date(cur.getFullYear(), cur.getMonth(), Math.min(dia, new Date(cur.getFullYear(), cur.getMonth() + 1, 0).getDate()))
    if (!pagos.has(comp) && venc > hoje) return ymd(venc)
    cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1)
  }
  const n = new Date(hoje.getFullYear(), hoje.getMonth() + 1, dia)
  return ymd(n)
}

// ── Subscription ─────────────────────────────────────────────────────────────
async function ensureSubscription(d: LeadBilling, customerId: string): Promise<string> {
  if (d.asaas_subscription_id) {
    try {
      const s = await api<{ id: string; status: string; value: number }>(`/subscriptions/${d.asaas_subscription_id}`)
      if (s.status === 'ACTIVE') {
        // mantém o valor sincronizado com o honorário do ERP
        if (Number(s.value) !== Number(d.valor_honorario)) {
          await api(`/subscriptions/${s.id}`, { method: 'PUT', body: JSON.stringify({ value: Number(d.valor_honorario), updatePendingPayments: true }) })
        }
        return s.id
      }
    } catch (e) { if (!asaasNaoExiste(e)) throw e /* falha momentânea: não cria outra assinatura */ }
  }
  // Antes de criar, reaproveita uma assinatura ATIVA do mesmo lead que já exista no Asaas (evita boleto em dobro)
  const ativa = await api<{ data: { id: string; status: string; deleted?: boolean }[] }>(
    `/subscriptions?customer=${encodeURIComponent(customerId)}&externalReference=${encodeURIComponent(d.id)}&status=ACTIVE&limit=1`
  )
  const existente = ativa.data?.find(x => x.status === 'ACTIVE' && !x.deleted)
  if (existente) {
    await pool.query(`UPDATE leads SET asaas_subscription_id = $2 WHERE id = $1`, [d.id, existente.id])
    return existente.id
  }
  const s = await api<{ id: string }>('/subscriptions', {
    method: 'POST',
    body: JSON.stringify({
      customer: customerId,
      billingType: 'UNDEFINED', // cliente escolhe boleto, PIX ou cartão na fatura
      value: Number(d.valor_honorario),
      nextDueDate: await proximoVencimento(d),
      cycle: 'MONTHLY',
      description: `Honorários contábeis — ${d.emp_nome || d.nome}`,
      externalReference: d.id,
    }),
  })
  await pool.query(`UPDATE leads SET asaas_subscription_id = $2 WHERE id = $1`, [d.id, s.id])
  return s.id
}

// ── Cobranças (payments) ─────────────────────────────────────────────────────
const PAGO = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'])

export async function upsertCobranca(p: AsaasPayment, leadId: string, empresaId: string | null, competenciaOverride?: string) {
  const pagoEm = PAGO.has(p.status) ? (p.clientPaymentDate || p.paymentDate || null) : null
  const avulso = String(p.externalReference ?? '').startsWith('avulso:')
  // Competência: a já gravada na cobrança vale (ex.: link avulso de um mês atrasado, que vence
  // no mês atual mas quita o mês antigo); só um override explícito a substitui.
  const up = await pool.query(
    `INSERT INTO financeiro_cobrancas
       (empresa_id, lead_id, asaas_payment_id, asaas_subscription_id, competencia, valor, vencimento, status, billing_type, invoice_url, bank_slip_url, pago_em, raw, tipo)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$15)
     ON CONFLICT (asaas_payment_id) DO UPDATE SET
       status = EXCLUDED.status, valor = EXCLUDED.valor, vencimento = EXCLUDED.vencimento,
       competencia = CASE WHEN $14::boolean THEN EXCLUDED.competencia ELSE financeiro_cobrancas.competencia END,
       billing_type = EXCLUDED.billing_type, invoice_url = EXCLUDED.invoice_url, bank_slip_url = EXCLUDED.bank_slip_url,
       pago_em = EXCLUDED.pago_em, raw = EXCLUDED.raw, atualizado_em = now()
     RETURNING to_char(competencia, 'YYYY-MM-DD') AS competencia, tipo`,
    [empresaId, leadId, p.id, p.subscription ?? null, competenciaOverride ?? compOf(p.dueDate), Number(p.value || 0), p.dueDate, p.status, p.billingType,
     p.invoiceUrl ?? null, p.bankSlipUrl ?? null, pagoEm, JSON.stringify(p), !!competenciaOverride, avulso ? 'avulso' : 'honorario']
  )
  const competencia: string = up.rows[0].competencia
  if (avulso || up.rows[0].tipo === 'avulso') {
    // Serviço avulso: só registra o caixa quando pago — não dá baixa em mês de honorário
    if (pagoEm) await lancarFluxoCaixa(p, leadId, empresaId, competencia, pagoEm)
    return
  }
  // Descrição no Asaas (aparece no boleto/fatura): "… — referente a setembro/2026" (mês dos serviços)
  if (p.status === 'PENDING' && !/referente a/i.test(p.description ?? '')) {
    const ref = referenciaDe(competencia)?.extenso
    if (ref) {
      const base = (p.description || 'Honorários contábeis').trim()
      api(`/payments/${p.id}`, { method: 'PUT', body: JSON.stringify({ description: `${base} — referente a ${ref}` }) }).catch(() => { /* não bloqueia */ })
    }
  }
  // Baixa automática: pagamento recebido → financeiro_pagamentos (uma vez por competência)
  if (pagoEm) {
    const ja = await pool.query(`SELECT 1 FROM financeiro_pagamentos WHERE lead_id = $1 AND competencia = $2 LIMIT 1`, [leadId, competencia])
    if (!ja.rows[0]) {
      await pool.query(
        `INSERT INTO financeiro_pagamentos (lead_id, competencia, valor, pago_em, empresa_id)
         VALUES ($1, $2, $3, $4, COALESCE($5, (SELECT empresa_id FROM leads WHERE id = $1)))`,
        [leadId, competencia, Number(p.value || 0), pagoEm, empresaId]
      )
    }
    // Fluxo de caixa: honorário líquido vira ENTRADA e a tarifa Asaas vira DESPESA (uma vez por cobrança)
    await lancarFluxoCaixa(p, leadId, empresaId, competencia, pagoEm)
  }
}

// Cria os lançamentos de caixa a partir de um pagamento Asaas recebido:
//  entrada = valor líquido (o que caiu na conta) | despesa = tarifa Asaas (bruto − líquido)
async function lancarFluxoCaixa(p: AsaasPayment, leadId: string, empresaId: string | null, competencia: string, pagoEm: string) {
  const cob = await pool.query(`SELECT lancado FROM financeiro_cobrancas WHERE asaas_payment_id = $1`, [p.id])
  if (cob.rows[0]?.lancado) return
  const bruto = Number(p.value || 0)
  let net = Number(p.netValue ?? 0)
  if (!net) { try { const full = await api<{ netValue?: number }>(`/payments/${p.id}`); net = Number(full.netValue ?? bruto) } catch { net = bruto } }
  const tarifa = Math.max(0, +(bruto - net).toFixed(2))
  const nome = (await pool.query(
    `SELECT COALESCE(NULLIF(c.emp_nome,''), l.nome) AS nome FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1`, [leadId]
  )).rows[0]?.nome || 'Cliente'
  const compBR = `${competencia.slice(5, 7)}/${competencia.slice(0, 4)}`
  const cobInfo = (await pool.query(`SELECT tipo, servico FROM financeiro_cobrancas WHERE asaas_payment_id = $1`, [p.id])).rows[0]
  const ehAvulso = cobInfo?.tipo === 'avulso'
  const empExpr = 'COALESCE($7, (SELECT id FROM empresas WHERE slug = \'nauta\'))'
  await pool.query(
    `INSERT INTO fin_lancamentos (tipo, categoria, descricao, cliente_nome, valor, data, autor, empresa_id, origem, origem_ref)
     VALUES ('entrada', $8, $1, $2, $3, $4, $5, ${empExpr}, 'asaas', $6)`,
    [ehAvulso ? `Serviço avulso: ${cobInfo?.servico || 'serviço'} — ${nome}` : `Honorário ${nome} — ${compBR}`, nome, net, pagoEm, 'Asaas', p.id, empresaId, ehAvulso ? 'Serviços avulsos' : 'Honorários']
  )
  if (tarifa > 0) {
    await pool.query(
      `INSERT INTO fin_lancamentos (tipo, categoria, descricao, cliente_nome, valor, data, autor, empresa_id, origem, origem_ref)
       VALUES ('despesa', 'Tarifas Asaas', $1, $2, $3, $4, $5, ${empExpr}, 'asaas', $6)`,
      [`Tarifa Asaas — ${nome} ${compBR}`, nome, tarifa, pagoEm, 'Asaas', p.id, empresaId]
    )
  }
  await pool.query(`UPDATE financeiro_cobrancas SET lancado = true WHERE asaas_payment_id = $1`, [p.id])
}

async function syncPayments(leadId: string, subscriptionId: string, empresaId: string | null) {
  const r = await api<{ data: AsaasPayment[] }>(`/subscriptions/${subscriptionId}/payments?limit=100`)
  for (const p of r.data || []) await upsertCobranca(p, leadId, empresaId)
  return (r.data || []).length
}

// ── Operações públicas ───────────────────────────────────────────────────────
// Antecedência máxima (dias) para criar a assinatura/1º boleto no Asaas.
export const JANELA_ASSINATURA_DIAS = 14 // = antecedência configurada no painel do Asaas (14 dias)

export async function sincronizarLead(leadId: string) {
  const d = await dadosLead(leadId)
  // Clientes da Nauta Contabilidade são cobrados manualmente — ficam fora do Asaas/régua.
  if ((d.contabilidade || 'atuan') === 'nauta') return { leadId, ok: true, pulado: 'nauta (cobrança manual)' }
  if (d.situacao === 'inativo') { const r = await encerrarCobrancasFuturas(leadId); return { leadId, ok: true, cancelado: true, excluidas: r.excluidas } }
  if (!(Number(d.valor_honorario) > 0)) throw new Error('Lead sem honorário definido')
  // Assinatura nova só nasce perto do 1º vencimento: o boleto registrado aparece na hora no DDA
  // do cliente, então quem começa a pagar daqui a semanas não pode ver boleto antes da hora.
  // A rotina diária (régua, acao=sincronizar) cria a assinatura quando entrar na janela.
  if (!d.asaas_subscription_id) {
    const prox = await proximoVencimento(d)
    const limite = new Date(); limite.setHours(0, 0, 0, 0); limite.setDate(limite.getDate() + JANELA_ASSINATURA_DIAS)
    if (new Date(`${prox}T00:00:00`) > limite) return { leadId, ok: true, pulado: `aguardando — 1º vencimento ${prox.split('-').reverse().join('/')}` }
  }
  const customerId = await ensureCustomer(d)
  const subId = await ensureSubscription({ ...d, asaas_customer_id: customerId }, customerId)
  const n = await syncPayments(d.id, subId, d.empresa_id)
  emitCrmChange()
  return { leadId, ok: true, customerId, subscriptionId: subId, cobrancas: n }
}

export async function cancelarAssinatura(leadId: string) {
  const d = await dadosLead(leadId)
  if (d.asaas_subscription_id) {
    // 13/11/2026: só limpa o vínculo se o Asaas confirmar (removida ou inexistente); outro erro interrompe,
    // senão o ERP achava que cancelou e o cliente seguia recebendo boleto.
    try { await api(`/subscriptions/${d.asaas_subscription_id}`, { method: 'DELETE' }) }
    catch (e) {
      if (!asaasNaoExiste(e)) {
        const s = await api<{ deleted?: boolean; status?: string }>(`/subscriptions/${d.asaas_subscription_id}`).catch(() => null)
        if (!s?.deleted) throw e
      }
    }
    await pool.query(`UPDATE leads SET asaas_subscription_id = NULL WHERE id = $1`, [leadId])
  }
  return { ok: true }
}

// Cliente inativado ("Ativa? Não" no cadastro — 06/11/2026, usuário): exclui TODAS as cobranças para frente.
// Cancela a assinatura (não gera mais boleto) e apaga no Asaas as cobranças pendentes que ainda não venceram
// (honorário e avulso). As já vencidas ficam (continuam devidas).
export async function encerrarCobrancasFuturas(leadId: string) {
  await cancelarAssinatura(leadId)
  const r = await pool.query(
    `SELECT id, asaas_payment_id FROM financeiro_cobrancas WHERE lead_id = $1 AND status = 'PENDING' AND vencimento >= current_date`, [leadId]
  )
  let excluidas = 0
  for (const c of r.rows) {
    if (c.asaas_payment_id) {
      try { await api(`/payments/${c.asaas_payment_id}`, { method: 'DELETE' }) }
      catch (e) {
        // já removida no Asaas: segue; qualquer outro erro interrompe (não marca como excluída o que continua lá)
        const p = await api<{ deleted?: boolean }>(`/payments/${c.asaas_payment_id}`).catch(() => null)
        if (!p?.deleted) throw e
      }
    }
    await pool.query(`UPDATE financeiro_cobrancas SET status = 'DELETED', atualizado_em = now() WHERE id = $1`, [c.id])
    excluidas++
  }
  emitCrmChange()
  return { ok: true, excluidas }
}

// Baixa manual (cliente pagou fora do Asaas: PIX direto, dinheiro…): avisa o Asaas que as
// cobranças daquela competência foram recebidas ("receiveInCash"), senão ele — e a nossa régua —
// continuam cobrando. lancado=true: o caixa da baixa manual não vira lançamento duplicado.
export async function quitarNoAsaas(leadId: string, competencia: string, valor: number | null, pagoEm: string | null) {
  if (!asaasConfigurado()) return []
  const data = pagoEm && pagoEm <= ymd(new Date()) ? pagoEm : ymd(new Date())
  const r = await pool.query(
    `SELECT id, asaas_payment_id, valor FROM financeiro_cobrancas
      WHERE lead_id = $1 AND tipo = 'honorario' AND to_char(competencia,'YYYY-MM') = $2 AND status IN ('PENDING','OVERDUE') AND asaas_payment_id IS NOT NULL`,
    [leadId, competencia.slice(0, 7)]
  )
  const out: { asaasPaymentId: string; ok: boolean; erro?: string }[] = []
  for (const c of r.rows) {
    await pool.query(`UPDATE financeiro_cobrancas SET lancado = true WHERE id = $1`, [c.id])
    try {
      const p = await api<AsaasPayment>(`/payments/${c.asaas_payment_id}/receiveInCash`, {
        method: 'POST',
        body: JSON.stringify({ paymentDate: data, value: Number(valor ?? c.valor), notifyCustomer: false }),
      })
      await pool.query(`UPDATE financeiro_cobrancas SET status = $2, pago_em = $3, atualizado_em = now() WHERE id = $1`, [c.id, p.status || 'RECEIVED_IN_CASH', data])
      out.push({ asaasPaymentId: c.asaas_payment_id, ok: true })
    } catch (e) {
      await pool.query(`UPDATE financeiro_cobrancas SET lancado = false WHERE id = $1`, [c.id])
      out.push({ asaasPaymentId: c.asaas_payment_id, ok: false, erro: (e as Error).message })
    }
  }
  if (out.length) emitCrmChange()
  return out
}

// Muda o DIA de vencimento do cliente (ex.: todo dia 10 → todo dia 15):
//  • leads.honorario_vencimento (mesmo mês do 1º vencimento, dia novo)
//  • boletos Asaas em aberto que ainda não venceram (mesmo mês, dia novo) — links de atraso ficam como estão
//  • assinatura no Asaas (próximas cobranças nascem no dia novo)
const diaNoMes = (ym: string, dia: number) => {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(Math.min(dia, new Date(y, m, 0).getDate())).padStart(2, '0')}`
}
export async function alterarDiaVencimento(leadId: string, dia: number) {
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) throw new Error('Dia inválido (1 a 31)')
  const d = await dadosLead(leadId)
  const hoje = ymd(new Date())
  if (d.honorario_vencimento) {
    const v1 = typeof d.honorario_vencimento === 'string' ? d.honorario_vencimento.slice(0, 7) : ymd(new Date(d.honorario_vencimento)).slice(0, 7)
    await pool.query(`UPDATE leads SET honorario_vencimento = $2 WHERE id = $1`, [leadId, diaNoMes(v1, dia)])
  }
  const boletos: { vencimentoAntigo: string; vencimentoNovo: string; ok: boolean; erro?: string }[] = []
  if (asaasConfigurado()) {
    const r = await pool.query(
      `SELECT id, asaas_payment_id, to_char(vencimento,'YYYY-MM-DD') AS venc FROM financeiro_cobrancas
        WHERE lead_id = $1 AND tipo = 'honorario' AND status = 'PENDING' AND asaas_payment_id IS NOT NULL AND vencimento >= current_date
          AND to_char(competencia,'YYYY-MM') = to_char(vencimento,'YYYY-MM')`, [leadId]
    )
    for (const c of r.rows) {
      const novo = diaNoMes(String(c.venc).slice(0, 7), dia)
      if (novo === c.venc) continue
      if (novo <= hoje) { boletos.push({ vencimentoAntigo: c.venc, vencimentoNovo: novo, ok: false, erro: 'data nova já passou — boleto mantido' }); continue }
      try {
        await api(`/payments/${c.asaas_payment_id}`, { method: 'PUT', body: JSON.stringify({ dueDate: novo }) })
        await pool.query(`UPDATE financeiro_cobrancas SET vencimento = $2, atualizado_em = now() WHERE id = $1`, [c.id, novo])
        boletos.push({ vencimentoAntigo: c.venc, vencimentoNovo: novo, ok: true })
      } catch (e) { boletos.push({ vencimentoAntigo: c.venc, vencimentoNovo: novo, ok: false, erro: (e as Error).message }) }
    }
    if (d.asaas_subscription_id) {
      try {
        const s = await api<{ nextDueDate: string }>(`/subscriptions/${d.asaas_subscription_id}`)
        if (s.nextDueDate) {
          let prox = diaNoMes(s.nextDueDate.slice(0, 7), dia)
          if (prox <= hoje) { const n = new Date(`${prox}T00:00:00`); n.setMonth(n.getMonth() + 1, 1); prox = diaNoMes(ymd(n).slice(0, 7), dia) }
          await api(`/subscriptions/${d.asaas_subscription_id}`, { method: 'PUT', body: JSON.stringify({ nextDueDate: prox }) })
        }
      } catch (e) { boletos.push({ vencimentoAntigo: 'assinatura', vencimentoNovo: '', ok: false, erro: (e as Error).message }) }
    }
  }
  emitCrmChange()
  return { ok: true, dia, boletos }
}

// Exclui a cobrança de um mês (pela ficha › Financeiro): apaga o boleto no Asaas, se houver, e marca o
// mês como DISPENSADO (linha em financeiro_pagamentos c/ valor 0 e dispensado=true) para a régua/atraso
// não recriarem a cobrança. Só para meses ainda não liquidados. Desfazer = excluir o "pagamento" dispensado.
export async function excluirCobrancaMes(leadId: string, competencia: string) {
  const comp = competencia.slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(comp)) throw new Error('Mês inválido')
  const pago = await pool.query(
    `SELECT 1 FROM financeiro_pagamentos WHERE lead_id = $1 AND to_char(competencia,'YYYY-MM') = $2 AND pago_em IS NOT NULL AND NOT dispensado LIMIT 1`,
    [leadId, comp]
  )
  if (pago.rows[0]) throw new Error('Esta cobrança já foi paga — não pode ser excluída')
  const cobs = (await pool.query(
    `SELECT id, asaas_payment_id, status FROM financeiro_cobrancas WHERE lead_id = $1 AND tipo = 'honorario' AND to_char(competencia,'YYYY-MM') = $2 AND status <> 'DELETED'`,
    [leadId, comp]
  )).rows
  if (cobs.some(c => PAGO.has(c.status))) throw new Error('Esta cobrança já foi paga no Asaas — não pode ser excluída')
  for (const c of cobs) {
    if (c.asaas_payment_id && asaasConfigurado()) {
      try { await api(`/payments/${c.asaas_payment_id}`, { method: 'DELETE' }) }
      catch (e) { if (!/404|not found|não encontrad/i.test((e as Error).message)) throw new Error('Asaas recusou a exclusão: ' + (e as Error).message) }
    }
    await pool.query(`UPDATE financeiro_cobrancas SET status = 'DELETED', atualizado_em = now() WHERE id = $1`, [c.id])
  }
  await pool.query(
    `INSERT INTO financeiro_pagamentos (lead_id, competencia, valor, pago_em, empresa_id, dispensado)
     SELECT $1, ($2 || '-01')::date, 0, now(), (SELECT empresa_id FROM leads WHERE id = $1), true
      WHERE NOT EXISTS (SELECT 1 FROM financeiro_pagamentos WHERE lead_id = $1 AND to_char(competencia,'YYYY-MM') = $2 AND dispensado)`,
    [leadId, comp]
  )
  emitCrmChange()
  return { ok: true, competencia: comp, boletosApagados: cobs.filter(c => c.asaas_payment_id).length }
}

// Desfaz a baixa manual no Asaas (quando o pagamento lançado à mão é excluído): a cobrança volta a ficar em aberto.
export async function desfazerQuitacaoAsaas(leadId: string, competencia: string) {
  if (!asaasConfigurado()) return []
  const r = await pool.query(
    `SELECT id, asaas_payment_id FROM financeiro_cobrancas
      WHERE lead_id = $1 AND tipo = 'honorario' AND to_char(competencia,'YYYY-MM') = $2 AND status = 'RECEIVED_IN_CASH' AND asaas_payment_id IS NOT NULL`,
    [leadId, competencia.slice(0, 7)]
  )
  const out: { asaasPaymentId: string; ok: boolean; erro?: string }[] = []
  for (const c of r.rows) {
    try {
      const p = await api<AsaasPayment>(`/payments/${c.asaas_payment_id}/undoReceivedInCash`, { method: 'POST' })
      await pool.query(`UPDATE financeiro_cobrancas SET status = $2, pago_em = NULL, lancado = false, atualizado_em = now() WHERE id = $1`, [c.id, p.status || 'PENDING'])
      out.push({ asaasPaymentId: c.asaas_payment_id, ok: true })
    } catch (e) { out.push({ asaasPaymentId: c.asaas_payment_id, ok: false, erro: (e as Error).message }) }
  }
  if (out.length) emitCrmChange()
  return out
}

// Link do honorário ATRASADO (meses de antes do Asaas, sem boleto): cobrança avulsa no Asaas
// para o mês em aberto mais antigo, vencendo em 3 dias, com multa 2% + juros 1% a.m. pro rata
// desde o vencimento original. A competência fica gravada → o pagamento quita o mês certo.
export const MULTA_ATRASO = 0.02
export const JUROS_MES_ATRASO = 0.01
// semEncargos = true → cobra só o honorário (sem multa e sem juros), a critério do escritório.
export async function gerarCobrancaAtraso(leadId: string, diasVencimento = 3, semEncargos = false) {
  const d = await dadosLead(leadId)
  if ((d.contabilidade || 'atuan') === 'nauta') throw new Error('Cliente da Nauta Contabilidade — cobrança manual')
  const hon = Number(d.valor_honorario)
  if (!(hon > 0)) throw new Error('Lead sem honorário definido')
  if (!d.honorario_vencimento) throw new Error('Lead sem 1º vencimento definido')
  const pagos = new Set((await pool.query(
    `SELECT to_char(competencia,'YYYY-MM') AS c FROM financeiro_pagamentos WHERE lead_id = $1 AND pago_em IS NOT NULL`, [leadId]
  )).rows.map(r => String(r.c)))
  const st = calcStatusFinanceiro(d.honorario_vencimento, pagos)
  if (st.status !== 'atrasado' || !st.proximoVencimento) throw new Error('Este cliente não tem honorário em atraso')
  const vencOrig = st.proximoVencimento // 1º mês vencido e não pago
  const comp = `${vencOrig.getFullYear()}-${String(vencOrig.getMonth() + 1).padStart(2, '0')}-01`

  const due = new Date(); due.setHours(0, 0, 0, 0); due.setDate(due.getDate() + diasVencimento)
  const dias = Math.max(0, Math.round((due.getTime() - new Date(vencOrig.getFullYear(), vencOrig.getMonth(), vencOrig.getDate()).getTime()) / 86400000))
  const multa = semEncargos ? 0 : +(hon * MULTA_ATRASO).toFixed(2)
  const juros = semEncargos ? 0 : +(hon * JUROS_MES_ATRASO * dias / 30).toFixed(2)
  const valor = +(hon + multa + juros).toFixed(2)
  const compBR = `${comp.slice(5, 7)}/${comp.slice(0, 4)}`
  const descricao = `Honorários contábeis — ${d.emp_nome || d.nome} — referente a ${referenciaDe(comp)?.extenso ?? compBR} (venc. original ${vencOrig.toLocaleDateString('pt-BR')}; ${semEncargos ? `em atraso, sem multa e juros: honorário ${hon.toFixed(2)}` : `em atraso: honorário ${hon.toFixed(2)} + multa ${multa.toFixed(2)} + juros ${juros.toFixed(2)}`})`
  const encargos = semEncargos ? { fine: { value: 0 }, interest: { value: 0 } } : { fine: { value: MULTA_ATRASO * 100 }, interest: { value: JUROS_MES_ATRASO * 100 } }

  // Já existe cobrança (assinatura ou link anterior) desse mês em aberto? Atualiza o próprio boleto
  // com os valores do dia (multa + juros) e vencimento em 3 dias — não cria outro. Se já foi
  // atualizado hoje e ainda vale, só reaproveita.
  const ja = (await pool.query(
    `SELECT id, asaas_payment_id, invoice_url, valor, to_char(vencimento,'YYYY-MM-DD') AS vencimento, (atualizado_em::date = current_date) AS hoje
       FROM financeiro_cobrancas
      WHERE lead_id = $1 AND tipo = 'honorario' AND competencia = $2::date AND status IN ('PENDING','OVERDUE') AND asaas_payment_id IS NOT NULL
      ORDER BY vencimento DESC LIMIT 1`, [leadId, comp]
  )).rows[0]
  if (ja) {
    if (ja.hoje && ja.vencimento >= ymd(new Date()) && Number(ja.valor) === valor) return { leadId, competencia: comp, reaproveitada: true, ...ja }
    const up = await api<AsaasPayment>(`/payments/${ja.asaas_payment_id}`, {
      method: 'PUT',
      body: JSON.stringify({
        value: valor, dueDate: ymd(due), description: descricao, ...encargos,
      }),
    })
    await pool.query(
      `UPDATE financeiro_cobrancas SET valor = $2, vencimento = $3, status = 'PENDING', invoice_url = COALESCE($4, invoice_url), atualizado_em = now() WHERE id = $1`,
      [ja.id, valor, ymd(due), up.invoiceUrl ?? null]
    )
    emitCrmChange()
    return { leadId, competencia: comp, reaproveitada: false, atualizada: true, asaas_payment_id: ja.asaas_payment_id, invoice_url: up.invoiceUrl ?? ja.invoice_url, valor, vencimento: ymd(due), honorario: hon, multa, juros, dias }
  }
  const customerId = await ensureCustomer(d)
  const p = await api<AsaasPayment>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      customer: customerId,
      billingType: 'UNDEFINED',
      value: valor,
      dueDate: ymd(due),
      description: descricao,
      externalReference: d.id,
      ...encargos,
    }),
  })
  await upsertCobranca(p, d.id, d.empresa_id, comp)
  emitCrmChange()
  return { leadId, competencia: comp, reaproveitada: false, asaas_payment_id: p.id, invoice_url: p.invoiceUrl ?? null, valor, vencimento: p.dueDate, honorario: hon, multa, juros, dias }
}

export async function sincronizarTodos(empresaId: string) {
  const r = await pool.query(
    `SELECT l.id, l.nome FROM leads l
      WHERE l.empresa_id = $1 AND l.financeiro_ativo = true AND l.valor_honorario > 0
        AND NOT EXISTS (SELECT 1 FROM clientes c WHERE c.lead_id = l.id AND c.situacao = 'inativo')
      ORDER BY l.nome`, [empresaId]
  )
  const out: { leadId: string; nome: string; ok: boolean; erro?: string }[] = []
  for (const l of r.rows) {
    try { await sincronizarLead(l.id); out.push({ leadId: l.id, nome: l.nome, ok: true }) }
    catch (e) { out.push({ leadId: l.id, nome: l.nome, ok: false, erro: (e as Error).message }) }
  }
  return out
}

// Webhook: { event: 'PAYMENT_RECEIVED', payment: {...} }
export async function processarWebhook(body: { event?: string; payment?: AsaasPayment }) {
  const p = body.payment
  if (!p?.id) return { ignored: true }
  // Cobrança apagada no Asaas: só marca como DELETED (o payload vem com status PENDING + deleted:true,
  // e gravar isso faria a cobrança "renascer" em aberto aqui)
  if (body.event === 'PAYMENT_DELETED' || p.deleted) {
    await pool.query(`UPDATE financeiro_cobrancas SET status = 'DELETED', atualizado_em = now() WHERE asaas_payment_id = $1`, [p.id])
    emitCrmChange()
    return { ok: true, event: body.event, deleted: p.id }
  }
  const r = await pool.query(
    `SELECT id, empresa_id FROM leads
      WHERE ($1::text IS NOT NULL AND asaas_subscription_id = $1)
         OR asaas_customer_id = $2
         OR id::text = $3
      LIMIT 1`,
    [p.subscription ?? null, p.customer, p.externalReference ?? '']
  )
  const lead = r.rows[0]
  if (!lead) return { ignored: true, motivo: 'lead não encontrado' }
  // Pagamento sem assinatura de boleto e com Pix Automático (criado/ativo) → é o QR do
  // Pix Automático ou um débito recorrente: quita a competência em aberto mais antiga.
  let compOverride: string | undefined
  // 13/11/2026: cobrança já registrada (ex.: link de atraso de um mês antigo) mantém a competência gravada;
  // o recálculo vale só para pagamento novo (QR do Pix Automático / débito recorrente).
  const jaRegistrada = (await pool.query(`SELECT 1 FROM financeiro_cobrancas WHERE asaas_payment_id = $1 LIMIT 1`, [p.id])).rows[0]
  if (!p.subscription && !jaRegistrada) {
    const pa = await pool.query(
      `SELECT 1 FROM financeiro_pix_automatico WHERE lead_id = $1 AND status IN ('CREATED','ACTIVE') LIMIT 1`, [lead.id]
    )
    if (pa.rows[0]) compOverride = await competenciaAberta(lead.id)
  }
  await upsertCobranca(p, lead.id, lead.empresa_id, compOverride)
  emitCrmChange()
  // 13/11/2026: pagamento recebido de cliente da Atuan → nota fiscal de serviço automática (lib/nfse.ts; nunca derruba o webhook)
  if (['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH'].includes(String(body.event))) {
    import('./nfse').then((m) => m.notaAutomatica(p.id)).catch(() => {})
  }
  return { ok: true, event: body.event, leadId: lead.id }
}

// Competência em aberto mais antiga do lead ('YYYY-MM-01'): a 1ª cobrança pendente/vencida;
// se não houver, o mês seguinte ao último pago; senão o mês do 1º vencimento.
export async function competenciaAberta(leadId: string): Promise<string> {
  const c = await pool.query(
    `SELECT to_char(competencia,'YYYY-MM-01') AS c FROM financeiro_cobrancas
      WHERE lead_id = $1 AND tipo = 'honorario' AND status IN ('PENDING','OVERDUE') ORDER BY vencimento ASC LIMIT 1`, [leadId]
  )
  if (c.rows[0]?.c) return c.rows[0].c
  const p = await pool.query(
    `SELECT to_char((MAX(competencia) + INTERVAL '1 month')::date,'YYYY-MM-01') AS c FROM financeiro_pagamentos WHERE lead_id = $1`, [leadId]
  )
  if (p.rows[0]?.c) return p.rows[0].c
  const l = await pool.query(`SELECT to_char(honorario_vencimento,'YYYY-MM-01') AS c FROM leads WHERE id = $1`, [leadId])
  return l.rows[0]?.c || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`
}

// PIX copia-e-cola de uma cobrança comum (fallback quando não há Pix Automático)
export async function pixDaCobranca(asaasPaymentId: string): Promise<string> {
  try { const r = await api<{ payload?: string }>(`/payments/${asaasPaymentId}/pixQrCode`); return r.payload || '' } catch { return '' }
}

// Pix Automático disponível para a conta? (recurso precisa ser habilitado pelo Asaas)
export async function pixAutomaticoDisponivel(): Promise<boolean> {
  try { await api('/pix/automatic/eligibility'); return true } catch { return false }
}

// Usados pelos módulos de Pix Automático e régua de cobrança
export { api as asaasApi, dadosLead, ensureCustomer }

// Consultas para a UI
export async function listCobrancasLead(leadId: string) {
  const r = await pool.query(
    `SELECT id, asaas_payment_id, to_char(competencia,'YYYY-MM') AS competencia, valor, to_char(vencimento,'YYYY-MM-DD') AS vencimento,
            status, billing_type, invoice_url, bank_slip_url, to_char(pago_em,'YYYY-MM-DD') AS pago_em
       FROM financeiro_cobrancas WHERE lead_id = $1 ORDER BY vencimento DESC`, [leadId]
  )
  return r.rows
}

// Resumo por lead: a cobrança em aberto mais antiga (ou a última paga) — para a tela de Faturamento
export async function resumoCobrancas(empresaId: string) {
  const r = await pool.query(
    `SELECT DISTINCT ON (lead_id) lead_id, status, to_char(vencimento,'YYYY-MM-DD') AS vencimento, invoice_url, bank_slip_url, valor
       FROM financeiro_cobrancas
      WHERE tipo = 'honorario' AND (empresa_id = $1 OR lead_id IN (SELECT id FROM leads WHERE empresa_id = $1))
      ORDER BY lead_id, (status IN ('PENDING','OVERDUE')) DESC, vencimento ASC`, [empresaId]
  )
  const map: Record<string, { status: string; vencimento: string; invoice_url: string | null; bank_slip_url: string | null; valor: number }> = {}
  for (const row of r.rows) map[String(row.lead_id)] = { status: row.status, vencimento: row.vencimento, invoice_url: row.invoice_url, bank_slip_url: row.bank_slip_url, valor: Number(row.valor) }
  return map
}

// ── Serviço avulso (ficha › Financeiro › "Cobrar serviço avulso") ───────────
// Cobrança única no Asaas, separada do honorário: externalReference "avulso:<lead>" → tipo 'avulso'.
export async function criarServicoAvulso(leadId: string, servico: string, valor: number, vencimento: string) {
  if (!servico.trim()) throw new Error('Informe o serviço prestado')
  if (!(valor > 0)) throw new Error('Informe o valor')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento) || vencimento < ymd(new Date())) throw new Error('Vencimento inválido (não pode ser no passado)')
  const d = await dadosLead(leadId)
  const customerId = await ensureCustomer(d)
  const p = await api<AsaasPayment>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      customer: customerId, billingType: 'UNDEFINED', value: +valor.toFixed(2), dueDate: vencimento,
      description: `${servico.trim()} — ${d.emp_nome || d.nome}`, externalReference: `avulso:${leadId}`,
    }),
  })
  await upsertCobranca(p, leadId, d.empresa_id)
  const r = await pool.query(
    `UPDATE financeiro_cobrancas SET tipo = 'avulso', servico = $2 WHERE asaas_payment_id = $1 RETURNING id`, [p.id, servico.trim()]
  )
  emitCrmChange()
  return { id: String(r.rows[0]?.id ?? ''), asaas_payment_id: p.id, invoice_url: p.invoiceUrl ?? null, valor: p.value, vencimento: p.dueDate }
}

export async function listServicosAvulsos(leadId: string) {
  const r = await pool.query(
    `SELECT id, servico, valor, to_char(vencimento,'YYYY-MM-DD') AS vencimento, status, to_char(pago_em,'YYYY-MM-DD') AS pago_em,
            invoice_url, to_char(criado_em,'YYYY-MM-DD') AS criado_em
       FROM financeiro_cobrancas WHERE lead_id = $1 AND tipo = 'avulso' AND status <> 'DELETED' ORDER BY vencimento DESC, criado_em DESC`, [leadId]
  )
  return r.rows
}

export async function excluirServicoAvulso(leadId: string, id: string) {
  const c = (await pool.query(`SELECT asaas_payment_id, status FROM financeiro_cobrancas WHERE id = $1 AND lead_id = $2 AND tipo = 'avulso'`, [id, leadId])).rows[0]
  if (!c) throw new Error('Cobrança não encontrada')
  if (PAGO.has(c.status)) throw new Error('Este serviço já foi pago — não pode ser excluído')
  if (c.asaas_payment_id) {
    try { await api(`/payments/${c.asaas_payment_id}`, { method: 'DELETE' }) }
    catch (e) { if (!/404|not found|não encontrad/i.test((e as Error).message)) throw new Error('Asaas recusou a exclusão: ' + (e as Error).message) }
  }
  await pool.query(`UPDATE financeiro_cobrancas SET status = 'DELETED', atualizado_em = now() WHERE id = $1`, [id])
  emitCrmChange()
  return { ok: true }
}


// ── Cartão de crédito recorrente (28/11/2026, usuário: "habilitar o pagamento recorrente em cartão de crédito") ──
// A assinatura do cliente passa de UNDEFINED (cliente escolhe boleto/PIX/cartão a cada fatura) para CREDIT_CARD: o cliente paga a
// próxima fatura pelo link com o cartão, o Asaas guarda o cartão e as mensalidades seguintes são cobradas nele automaticamente.
export interface CartaoRecorrente { ativo: boolean; assinatura: string | null; link: string | null; vencimento: string | null; valor: number | null }

async function assinaturaDoLead(leadId: string): Promise<string | null> {
  return (await pool.query(`SELECT asaas_subscription_id FROM leads WHERE id = $1`, [leadId])).rows[0]?.asaas_subscription_id ?? null
}

async function proximaFatura(sub: string) {
  const ps = await api<{ data: AsaasPayment[] }>(`/subscriptions/${sub}/payments?status=PENDING&limit=20`)
  return (ps.data || []).filter(p => !p.deleted).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null
}

export async function getCartaoRecorrente(leadId: string): Promise<CartaoRecorrente> {
  const sub = await assinaturaDoLead(leadId)
  if (!sub) return { ativo: false, assinatura: null, link: null, vencimento: null, valor: null }
  const s = await api<{ billingType: string; status: string }>(`/subscriptions/${sub}`)
  const p = s.billingType === 'CREDIT_CARD' ? await proximaFatura(sub) : null
  return { ativo: s.billingType === 'CREDIT_CARD', assinatura: sub, link: p?.invoiceUrl ?? null, vencimento: p?.dueDate ?? null, valor: p ? Number(p.value) : null }
}

export async function setCartaoRecorrente(leadId: string, ativar: boolean): Promise<CartaoRecorrente> {
  const sub = await assinaturaDoLead(leadId)
  if (!sub) throw new Error('Cliente sem assinatura no Asaas. Clique em sincronizar o cliente primeiro.')
  await api(`/subscriptions/${sub}`, { method: 'PUT', body: JSON.stringify({ billingType: ativar ? 'CREDIT_CARD' : 'UNDEFINED', updatePendingPayments: true }) })
  try { await sincronizarLead(leadId) } catch { /* só atualiza a tabela local; não impede */ }
  return getCartaoRecorrente(leadId)
}
