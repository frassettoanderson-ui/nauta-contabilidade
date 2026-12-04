import pool from './db'
import { asaasConfigurado, sincronizarLead } from './asaas'
import { isContratoPronto } from './contratos'
import { emitCrmChange } from './realtime'
import { calcStatusFinanceiro, vencimentoAjustado } from './financeiro-calc'
import { syncEmpresaFromLead } from './obrigo-sync'
import { preencherDatasAbertura } from './cnpj-abertura'
import { emitir, emitirDoLead, montarLead } from './integracoes'
const ymdLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export type Lead = {
  id?: string
  nome: string
  whatsapp: string
  email: string
  interesse: string
  etapa?: string
  classificacao?: number
  criado_em?: string
}

export interface Atividade {
  id: string
  lead_id: string
  descricao: string
  autor: string | null
  criado_em: string
}

export interface Lembrete {
  id: string
  lead_id: string
  descricao: string
  data: string
  concluido: boolean
  criado_em: string
}

// ─── CRIAÇÃO / LISTAGEM ──────────────────────────────────────────────────

export async function insertLead(lead: {
  nome: string; whatsapp: string; email: string; interesse: string
  etapa?: string; classificacao?: number
  responsavel_id?: string | null; responsavel_nome?: string | null
  origem?: string | null
  indicado_por?: string | null
  empresa_id?: string | null
}) {
  // Sem empresa (ex.: lead vindo do site público) -> cai na Nauta.
  const res = await pool.query(
    `INSERT INTO leads (nome, whatsapp, email, interesse, etapa, classificacao, responsavel_id, responsavel_nome, origem, indicado_por, empresa_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11, (SELECT id FROM empresas WHERE slug = 'atuan'))) RETURNING *`,
    [lead.nome, lead.whatsapp, lead.email, lead.interesse, lead.etapa ?? 'novo', lead.classificacao ?? 0,
     lead.responsavel_id ?? null, lead.responsavel_nome ?? null, lead.origem ?? null, lead.indicado_por ?? null, lead.empresa_id ?? null]
  )
  emitCrmChange()
  // Integrações: avisa os webhooks do perfil (lead.criado)
  void emitir(res.rows[0]?.empresa_id, 'lead.criado', { lead: montarLead(res.rows[0]) })
  return res.rows[0]
}

export async function getLeads(opts: { userId?: string; role?: string; empresaId: string }) {
  // admin/gerente veem todos; comercial (e demais) veem apenas os seus
  const verTodos = opts.role === 'admin' || opts.role === 'gerente'
  const params: unknown[] = [opts.empresaId]
  if (!verTodos) params.push(opts.userId)
  const res = await pool.query(
    `SELECT l.*,
      (SELECT COUNT(*) FROM lead_lembretes ll
        WHERE ll.lead_id = l.id AND ll.concluido = false AND ll.data <= CURRENT_DATE) AS lembretes_pendentes,
      (SELECT autentique_status FROM contratos c WHERE c.lead_id = l.id ORDER BY c.criado_em DESC LIMIT 1) AS contrato_autentique_status,
      (SELECT status FROM contratos c WHERE c.lead_id = l.id ORDER BY c.criado_em DESC LIMIT 1) AS contrato_status
     FROM leads l
     WHERE COALESCE(l.em_onboarding, false) = false
       AND l.empresa_id = $1
       ${verTodos ? '' : 'AND l.responsavel_id = $2'}
     ORDER BY l.criado_em DESC`,
    params
  )
  const leads = res.rows

  // Anexa info de cadastro (id + completude) por lead
  const cli = await pool.query(`SELECT * FROM clientes WHERE lead_id IS NOT NULL AND empresa_id = $1`, [opts.empresaId])
  const soc = await pool.query(`SELECT * FROM cliente_socios WHERE empresa_id = $1`, [opts.empresaId])
  const sociosByCliente: Record<string, unknown[]> = {}
  for (const s of soc.rows) {
    (sociosByCliente[s.cliente_id] ||= []).push(s)
  }
  const cliByLead: Record<string, Record<string, unknown>> = {}
  for (const c of cli.rows) {
    cliByLead[c.lead_id] = { ...c, socios: sociosByCliente[c.id] || [] }
  }

  for (const l of leads) {
    const c = cliByLead[l.id]
    l.cliente_id = c ? c.id : null
    l.cadastro_completo = isContratoPronto(c, l)
  }
  return leads
}

export async function getLeadDetail(id: string) {
  const lead = await pool.query(`SELECT * FROM leads WHERE id = $1`, [id])
  if (!lead.rows[0]) return null
  const atividades = await pool.query(
    `SELECT * FROM lead_atividades WHERE lead_id = $1 ORDER BY criado_em DESC`, [id]
  )
  const lembretes = await pool.query(
    `SELECT * FROM lead_lembretes WHERE lead_id = $1 ORDER BY concluido ASC, data ASC`, [id]
  )
  return { ...lead.rows[0], atividades: atividades.rows, lembretes: lembretes.rows }
}

const LEAD_UPDATE_COLS = new Set([
  'nome', 'whatsapp', 'email', 'interesse', 'etapa', 'classificacao',
  'valor_honorario', 'valor_abertura', 'honorario_vencimento', 'negociacao_obs',
  'origem', 'indicado_por',
])

export async function updateLead(id: string, fields: Record<string, unknown>) {
  const keys = Object.keys(fields).filter(k => LEAD_UPDATE_COLS.has(k))
  if (keys.length === 0) return
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ')
  const values = keys.map(k => fields[k])
  await pool.query(`UPDATE leads SET ${sets} WHERE id = $1`, [id, ...values])

  // Unificação de contato: espelha nome/whatsapp/email do lead no cadastro do cliente,
  // para que o mesmo dado apareça em todas as telas (fonte única de contato = o lead).
  if ('nome' in fields || 'whatsapp' in fields || 'email' in fields) {
    const tel = 'whatsapp' in fields ? (fields.whatsapp ?? null) : null
    const mail = 'email' in fields ? (fields.email ?? null) : null
    const nome = 'nome' in fields ? (fields.nome ?? null) : null
    await pool.query(
      `UPDATE clientes SET
         emp_telefone = COALESCE($2, emp_telefone),
         emp_email    = COALESCE($3, emp_email),
         cli_email    = COALESCE($3, cli_email),
         cli_nome_completo     = COALESCE(NULLIF(cli_nome_completo, ''), $4),
         emp_proprietario_nome = COALESCE(NULLIF(emp_proprietario_nome, ''), $4)
       WHERE lead_id = $1`,
      [id, tel, mail, nome]
    )
  }
  emitCrmChange()
  // 09/11/2026: fechou / mudou a negociação → contrato da Atuan sai sozinho (contrato-auto.ts)
  if (keys.some(k => ['etapa', 'interesse', 'valor_honorario', 'valor_abertura', 'honorario_vencimento', 'negociacao_obs', 'nome'].includes(k))) {
    void import('./contrato-auto').then(m => m.gerarContratoAutomatico(id)).catch(() => {})
  }
}

export async function deleteLead(id: string) {
  await pool.query(`DELETE FROM leads WHERE id = $1`, [id])
  emitCrmChange()
}

/** Há leads na coluna "Novo" do CRM (para o badge do menu Comercial)? */
export async function countLeadsNovos(): Promise<number> {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n FROM leads
      WHERE COALESCE(etapa, 'novo') = 'novo' AND COALESCE(em_onboarding, false) = false`
  )
  return r.rows[0]?.n ?? 0
}

// ─── ONBOARDING ──────────────────────────────────────────────────────────

/** Move o lead para o Onboarding (Etapa 1) na categoria informada. */
export async function iniciarOnboarding(leadId: string, categoria: string) {
  await pool.query(
    `UPDATE leads SET em_onboarding = true, onboarding_etapa = 1, onboarding_categoria = $2,
        onboarding_iniciado_em = COALESCE(onboarding_iniciado_em, NOW()),
        financeiro_ativo = true
      WHERE id = $1`,
    [leadId, categoria]
  )
  emitCrmChange()
  // Obrigô: a empresa sai da fase comercial (passa a aparecer nas listas)
  syncEmpresaFromLead(leadId).catch(() => {})
  // Integrações: boas-vindas etc. (onboarding.iniciado)
  void emitirDoLead(leadId, 'onboarding.iniciado', { categoria })
  // Cobrança automática: cria cliente + assinatura mensal no Asaas (não bloqueia o onboarding se falhar)
  if (asaasConfigurado()) {
    sincronizarLead(leadId).catch(e => console.error('[asaas] sincronizarLead falhou:', (e as Error).message))
  }
}

/** Lista os leads em onboarding de uma categoria. */
export async function getOnboardingLeads(categoria: string, empresaId: string) {
  const res = await pool.query(
    `SELECT id, nome, whatsapp, email, interesse, classificacao, onboarding_etapa, criado_em
       FROM leads
      WHERE em_onboarding = true AND onboarding_categoria = $1 AND empresa_id = $2
      ORDER BY criado_em DESC`,
    [categoria, empresaId]
  )
  return res.rows
}

/** Quantos leads estão na Etapa 1 do onboarding (para o badge "Novo"). */
export async function countOnboardingEtapa1(): Promise<number> {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n FROM leads WHERE em_onboarding = true AND onboarding_etapa = 1`
  )
  return r.rows[0]?.n ?? 0
}

/** Contagem de leads na Etapa 1 por categoria (legado — não mais usado no menu). */
export async function countOnboardingEtapa1PorCategoria(): Promise<Record<string, number>> {
  const r = await pool.query(
    `SELECT onboarding_categoria AS cat, COUNT(*)::int AS n
       FROM leads
      WHERE em_onboarding = true AND onboarding_etapa = 1 AND onboarding_categoria IS NOT NULL
      GROUP BY onboarding_categoria`
  )
  const out: Record<string, number> = {}
  for (const row of r.rows) out[row.cat] = row.n
  return out
}

// ─── ONBOARDING (checklist) ──────────────────────────────────────────────

export interface OnboardingCliente {
  id: string
  nome: string
  whatsapp: string
  email: string
  interesse: string
  valor_honorario: number | string | null
  onboarding_categoria: string | null
  cliente_id: string | null
  cadastro_completo: boolean
  checks: string[]
}

/** Clientes no onboarding (não concluídos) com os itens já marcados. */
export async function getOnboardingBoard(empresaId: string): Promise<OnboardingCliente[]> {
  const res = await pool.query(
    `SELECT l.* FROM leads l
      WHERE l.em_onboarding = true AND COALESCE(l.onboarding_concluido, false) = false
        AND l.empresa_id = $1
        -- 03/12/2026 (usuário): empresa inativada pelo botão da lista de Empresas do Obrigô sai do onboarding
        AND NOT EXISTS (SELECT 1 FROM clientes c WHERE c.lead_id = l.id AND c.situacao = 'inativo')
        -- 03/12/2026: inativa no Obrigô com COBRANÇA MANTIDA (marca 'obrigo:oculto' gravada pelo Obrigô) — some só do quadro;
        -- NÃO mexer em em_onboarding (com false o lead volta ao CRM comercial em "Fechado")
        AND NOT EXISTS (SELECT 1 FROM onboarding_checks oc WHERE oc.lead_id = l.id AND oc.item_key = 'obrigo:oculto')
      ORDER BY COALESCE(l.onboarding_iniciado_em, l.criado_em) DESC`, // mais novas primeiro (à esquerda)
    [empresaId]
  )
  const leads = res.rows
  const ids = leads.map(r => r.id)
  if (ids.length === 0) return []

  // Itens já marcados
  const checksByLead: Record<string, string[]> = {}
  const ch = await pool.query(`SELECT lead_id, item_key FROM onboarding_checks WHERE lead_id = ANY($1)`, [ids])
  for (const r of ch.rows) (checksByLead[r.lead_id] ||= []).push(r.item_key)

  // Cadastro do cliente (id + completude)
  const cli = await pool.query(`SELECT * FROM clientes WHERE lead_id = ANY($1)`, [ids])
  const soc = await pool.query(`SELECT * FROM cliente_socios WHERE empresa_id = $1`, [empresaId])
  const sociosByCliente: Record<string, unknown[]> = {}
  for (const s of soc.rows) (sociosByCliente[s.cliente_id] ||= []).push(s)
  const cliByLead: Record<string, Record<string, unknown>> = {}
  for (const c of cli.rows) cliByLead[c.lead_id] = { ...c, socios: sociosByCliente[c.id] || [] }
  preencherDatasAbertura(cli.rows) // data de abertura do CNPJ (Receita), em segundo plano

  return leads.map(l => {
    const c = cliByLead[l.id]
    return {
      id: l.id,
      nome: l.nome,
      whatsapp: l.whatsapp,
      email: l.email,
      interesse: l.interesse,
      valor_honorario: l.valor_honorario ?? null,
      // 1º honorário cadastrado pelo comercial (pré-preenche o "Concluir onboarding")
      honorario_vencimento: l.honorario_vencimento ? (l.honorario_vencimento instanceof Date ? ymdLocal(l.honorario_vencimento) : String(l.honorario_vencimento).slice(0, 10)) : null,
      onboarding_categoria: l.onboarding_categoria,
      cliente_id: c ? (c.id as string) : null,
      emp_nome: c ? ((c.emp_nome as string) ?? null) : null,
      emp_cnpj: c ? ((c.emp_cnpj as string) ?? null) : null,
      // só vale se foi consultada para o CNPJ atual
      emp_data_abertura: c && c.emp_data_abertura && String(c.emp_data_abertura_cnpj ?? '') === String(c.emp_cnpj ?? '').replace(/\D/g, '')
        ? (c.emp_data_abertura instanceof Date ? ymdLocal(c.emp_data_abertura as Date) : String(c.emp_data_abertura).slice(0, 10))
        : null,
      cadastro_completo: isContratoPronto(c, l),
      checks: checksByLead[l.id] || [],
    }
  })
}

export async function setOnboardingCheck(leadId: string, itemKey: string, done: boolean, byUser: string | null) {
  if (done) {
    await pool.query(
      `INSERT INTO onboarding_checks (lead_id, item_key, done_by) VALUES ($1, $2, $3)
       ON CONFLICT (lead_id, item_key) DO UPDATE SET done_by = $3, done_at = NOW()`,
      [leadId, itemKey, byUser]
    )
  } else {
    await pool.query(`DELETE FROM onboarding_checks WHERE lead_id = $1 AND item_key = $2`, [leadId, itemKey])
  }
  emitCrmChange()
  // Integrações: item do checklist (ou setor inteiro, quando é o marcador "setor:__done")
  const [setor, item] = itemKey.split(':')
  if (item === '__done') { if (done) void emitirDoLead(leadId, 'onboarding.setor_concluido', { setor, por: byUser }) }
  else void emitirDoLead(leadId, 'onboarding.item_marcado', { setor, item: itemKey, feito: done, por: byUser })
}

export async function concluirOnboarding(leadId: string, valor?: number | null, vencimento?: string | null) {
  await pool.query(
    `UPDATE leads
        SET onboarding_concluido = true,
            financeiro_ativo = true,
            financeiro_status = 'em_aberto',
            valor_honorario = COALESCE($2, valor_honorario),
            honorario_vencimento = $3
      WHERE id = $1`,
    [leadId, valor ?? null, vencimento ?? null]
  )
  emitCrmChange()
  // Libera a empresa no Obrigô (sai do onboarding → aparece no menu Empresas).
  void syncEmpresaFromLead(leadId)
  void emitirDoLead(leadId, 'onboarding.concluido')
}

// ─── FINANCEIRO ──────────────────────────────────────────────────────────

export async function listFinanceiro(empresaId: string, competencia?: string) {
  const res = await pool.query(
    `SELECT
        l.id AS lead_id, l.nome AS lead_nome, l.whatsapp, l.email,
        l.valor_honorario, l.honorario_vencimento, l.contabilidade,
        l.origem AS lead_origem, l.interesse AS lead_interesse,
        c.id AS cliente_id, c.emp_nome, c.emp_telefone, c.emp_cidade_estado, c.emp_regime, c.situacao AS cliente_situacao,
        COALESCE(
          (SELECT s.nome_completo FROM cliente_socios s WHERE s.cliente_id = c.id ORDER BY s.ordem ASC LIMIT 1),
          c.cli_nome_completo, l.nome
        ) AS responsavel
     FROM leads l
     LEFT JOIN clientes c ON c.lead_id = l.id
     WHERE l.financeiro_ativo = true AND l.empresa_id = $1`,
    [empresaId]
  )
  const rows = res.rows
  const ids = rows.map(r => r.lead_id)
  if (ids.length === 0) return []

  // Meses pagos por lead (+ valor pago no mês vigente, p/ o resumo do Faturamento)
  const pag = await pool.query(`SELECT lead_id, to_char(competencia, 'YYYY-MM') AS comp, to_char(pago_em, 'YYYY-MM') AS pago_mes, valor FROM financeiro_pagamentos WHERE lead_id = ANY($1) AND pago_em IS NOT NULL`, [ids])
  const pagosByLead: Record<string, Set<string>> = {}
  // Competência selecionada (YYYY-MM); padrão = mês atual. O seletor de mês no
  // Faturamento manda a competência para toda a tela refletir aquele mês.
  const compAtual = competencia && /^\d{4}-\d{2}$/.test(competencia)
    ? competencia
    : (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })()
  // pagoCompetencia: pago REFERENTE à competência selecionada (define se o mês está quitado).
  // recebidoNoMes: caixa efetivamente RECEBIDO no mês (por pago_em) — inclui atrasados de
  // competências anteriores quitados neste mês. É o "Recebido no mês" do faturamento.
  const pagoCompetenciaByLead: Record<string, number> = {}
  const recebidoNoMesByLead: Record<string, number> = {}
  for (const p of pag.rows) {
    (pagosByLead[p.lead_id] ||= new Set()).add(p.comp)
    if (p.comp === compAtual) pagoCompetenciaByLead[p.lead_id] = (pagoCompetenciaByLead[p.lead_id] || 0) + Number(p.valor || 0)
    if (p.pago_mes === compAtual) recebidoNoMesByLead[p.lead_id] = (recebidoNoMesByLead[p.lead_id] || 0) + Number(p.valor || 0)
  }

  // Prazo prometido mais recente (futuro) por lead
  const ev = await pool.query(
    `SELECT DISTINCT ON (lead_id) lead_id, prazo_pagamento
       FROM financeiro_eventos
      WHERE lead_id = ANY($1) AND prazo_pagamento IS NOT NULL AND prazo_pagamento >= CURRENT_DATE
      ORDER BY lead_id, prazo_pagamento ASC`, [ids]
  )
  const prazoByLead: Record<string, string> = {}
  for (const e of ev.rows) prazoByLead[e.lead_id] = e.prazo_pagamento

  // Boleto de honorário (Asaas) com vencimento na competência — aparece na Cobrança como "Vencem em <mês>"
  const bol = await pool.query(
    `SELECT DISTINCT ON (lead_id) id, lead_id, to_char(vencimento, 'YYYY-MM-DD') AS vencimento, valor, status, invoice_url, bank_slip_url
       FROM financeiro_cobrancas
      WHERE lead_id = ANY($1) AND competencia = $2::date AND status <> 'DELETED' AND COALESCE(tipo, 'honorario') = 'honorario'
      ORDER BY lead_id, criado_em DESC`, [ids, `${compAtual}-01`]
  )
  const boletoByLead: Record<string, unknown> = {}
  for (const b of bol.rows) boletoByLead[b.lead_id] = { id: String(b.id), vencimento: b.vencimento, valor: Number(b.valor || 0), status: b.status, link: b.invoice_url || b.bank_slip_url || null }

  const [cy, cm] = compAtual.split('-').map(Number)
  const selStart = new Date(cy, cm - 1, 1)
  const hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0)
  return rows.map(r => {
    const calc = calcStatusFinanceiro(r.honorario_vencimento, pagosByLead[r.lead_id] ?? new Set())
    const venc = r.honorario_vencimento ? new Date(r.honorario_vencimento) : null
    // Fatura na competência selecionada se o 1º vencimento é <= o mês selecionado.
    const faturaMes = !!venc && new Date(venc.getFullYear(), venc.getMonth(), 1) <= selStart
    const aReceberMes = faturaMes ? Number(r.valor_honorario || 0) : 0
    const pagoCompetencia = Number(pagoCompetenciaByLead[r.lead_id] || 0) // quitou a competência?
    const recebidoMes = Number(recebidoNoMesByLead[r.lead_id] || 0)       // caixa recebido no mês
    const emAbertoMes = Math.max(0, aReceberMes - pagoCompetencia)
    // Vencimento DA competência selecionada (coerente com A receber/Em aberto).
    const vencimentoMes = faturaMes && venc ? vencimentoAjustado(venc.getDate(), cy, cm - 1) : null
    // Status relativo à competência selecionada (não ao "hoje" global).
    let statusMes: 'em_dia' | 'a_vencer' | 'atrasado' = 'a_vencer'
    if (aReceberMes > 0 && pagoCompetencia >= aReceberMes) statusMes = 'em_dia'
    else if (vencimentoMes && vencimentoMes < hoje0) statusMes = 'atrasado'
    return {
      ...r,
      financeiro_status: statusMes,
      status_global: calc.status,
      meses_atraso: calc.mesesAtraso,
      proximo_vencimento: calc.proximoVencimento ? calc.proximoVencimento.toISOString().slice(0, 10) : null,
      vencimento_mes: vencimentoMes ? vencimentoMes.toISOString().slice(0, 10) : null,
      prazo_prometido: prazoByLead[r.lead_id] ?? null,
      competencia: compAtual,
      fatura_mes: faturaMes,
      a_receber_mes: aReceberMes,
      pago_mes: recebidoMes,           // caixa recebido no mês (inclui atrasados quitados agora)
      pago_competencia: pagoCompetencia,
      em_aberto_mes: emAbertoMes,
      boleto_mes: boletoByLead[r.lead_id] ?? null, // { id, vencimento, valor, status, link } do Asaas
    }
  }).filter(r => r.fatura_mes) // só clientes que faturam na competência selecionada
}

export async function listPagamentos(leadId: string) {
  const res = await pool.query(
    `SELECT id, to_char(competencia, 'YYYY-MM') AS competencia, valor, pago_em, criado_em, dispensado
       FROM financeiro_pagamentos WHERE lead_id = $1 ORDER BY competencia DESC`, [leadId]
  )
  return res.rows
}

export async function addPagamento(leadId: string, competencia: string, valor: number | null, pagoEm: string | null, empresaId?: string | null) {
  // competencia 'YYYY-MM' -> primeiro dia do mês; empresa_id obrigatório p/ aparecer no Dashboard
  const res = await pool.query(
    `INSERT INTO financeiro_pagamentos (lead_id, competencia, valor, pago_em, empresa_id)
     VALUES ($1, ($2 || '-01')::date, $3, $4, COALESCE($5, (SELECT id FROM empresas WHERE slug = 'atuan')))
     RETURNING id, to_char(competencia,'YYYY-MM') AS competencia, valor, pago_em, criado_em`,
    [leadId, competencia, valor, pagoEm, empresaId ?? null]
  )
  emitCrmChange()
  return res.rows[0]
}

export async function deletePagamento(id: string) {
  await pool.query(`DELETE FROM financeiro_pagamentos WHERE id = $1`, [id])
  emitCrmChange()
}

export async function listEventos(leadId: string) {
  const res = await pool.query(
    `SELECT id, tipo, descricao, prazo_pagamento, autor, criado_em
       FROM financeiro_eventos WHERE lead_id = $1 ORDER BY criado_em DESC`, [leadId]
  )
  return res.rows
}

export async function addEvento(leadId: string, tipo: string, descricao: string, prazo: string | null, autor: string | null) {
  const res = await pool.query(
    `INSERT INTO financeiro_eventos (lead_id, tipo, descricao, prazo_pagamento, autor)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, tipo, descricao, prazo_pagamento, autor, criado_em`,
    [leadId, tipo, descricao, prazo, autor]
  )
  emitCrmChange()
  return res.rows[0]
}

// ─── ATIVIDADES ──────────────────────────────────────────────────────────

export async function addAtividade(leadId: string, descricao: string, autor: string | null) {
  const res = await pool.query(
    `INSERT INTO lead_atividades (lead_id, descricao, autor) VALUES ($1, $2, $3) RETURNING *`,
    [leadId, descricao, autor]
  )
  emitCrmChange()
  return res.rows[0]
}

// ─── LEMBRETES ─────────────────────────────────────────────────────────────

export async function addLembrete(leadId: string, descricao: string, data: string, hora?: string | null) {
  const res = await pool.query(
    `INSERT INTO lead_lembretes (lead_id, descricao, data, hora) VALUES ($1, $2, $3, $4) RETURNING *`,
    [leadId, descricao, data, hora || null]
  )
  emitCrmChange()
  return res.rows[0]
}

export async function toggleLembrete(id: string, concluido: boolean) {
  await pool.query(`UPDATE lead_lembretes SET concluido = $1 WHERE id = $2`, [concluido, id])
  emitCrmChange()
}

export async function deleteLembrete(id: string) {
  await pool.query(`DELETE FROM lead_lembretes WHERE id = $1`, [id])
  emitCrmChange()
}

/** Lembretes pendentes (não concluídos) com nome do lead, p/ notificações. */
export async function getPendingLembretes() {
  const res = await pool.query(
    `SELECT ll.id, ll.lead_id, ll.descricao, ll.data, ll.hora, l.nome AS lead_nome
     FROM lead_lembretes ll
     JOIN leads l ON l.id = ll.lead_id
     WHERE ll.concluido = false
     ORDER BY ll.data ASC`
  )
  return res.rows
}
