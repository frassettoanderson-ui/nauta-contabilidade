import pool from './db'
import { asaasApi } from './asaas'
import { referenciaDe } from './referencia'

// ─── Nota fiscal de serviço automática (13/11/2026, usuário) ────────────────
// "Quando o cliente pagou (faturamento/cobranças), emitir a nota fiscal de serviço" — só clientes da ATUAN
// (leads.contabilidade = 'atuan'), automático. Quem emite é o próprio Asaas (módulo de Notas Fiscais da conta),
// ligado ao pagamento: POST /invoices { payment } + /authorize. A configuração fiscal da conta (inscrição
// municipal, certificado, senha da prefeitura) é feita no painel do Asaas; aqui fica só o serviço e o ISS.
// Só pagamentos a partir do momento em que a emissão automática foi ligada (nfse_config.inicio).

export interface NfseConfig {
  ativo: boolean; inicio: string | null; servico_id: string | null; servico_codigo: string | null; servico_nome: string | null
  iss: number | null; descricao: string; observacoes: string | null; atualizado_em: string; atualizado_por: string | null
}

const PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']
const FINAL = ['AUTHORIZED', 'CANCELED', 'ERROR', 'AGUARDANDO_CONFIG']

export async function lerConfig(): Promise<NfseConfig> {
  const r = await pool.query(`SELECT * FROM nfse_config WHERE id = 1`)
  const c = r.rows[0] || {}
  return { ...c, iss: c.iss == null ? null : Number(c.iss) }
}

export async function salvarConfig(dados: Partial<NfseConfig>, quem: string) {
  const atual = await lerConfig()
  const ativo = dados.ativo ?? atual.ativo
  // ao LIGAR a emissão automática, o ponto de partida é agora (pagamentos antigos não viram nota sozinhos)
  const inicio = ativo && !atual.ativo ? new Date().toISOString() : atual.inicio
  if (ativo) {
    const c = { ...atual, ...dados }
    if (!c.servico_codigo && !c.servico_id) throw new Error('Escolha o serviço municipal antes de ligar a emissão automática.')
    if (c.iss == null || Number.isNaN(Number(c.iss))) throw new Error('Informe a alíquota do ISS antes de ligar a emissão automática.')
  }
  await pool.query(
    `UPDATE nfse_config SET ativo = $1, inicio = $2, servico_id = $3, servico_codigo = $4, servico_nome = $5, iss = $6,
       descricao = $7, observacoes = $8, atualizado_em = now(), atualizado_por = $9 WHERE id = 1`,
    [ativo, inicio, dados.servico_id ?? atual.servico_id, dados.servico_codigo ?? atual.servico_codigo,
      dados.servico_nome ?? atual.servico_nome, dados.iss ?? atual.iss, (dados.descricao ?? atual.descricao) || atual.descricao,
      dados.observacoes ?? atual.observacoes, quem]
  )
  return lerConfig()
}

// Situação do módulo fiscal da conta no Asaas (o que falta configurar lá)
export async function situacaoAsaas() {
  const out: { configurado: boolean; detalhes: Record<string, unknown>; erro?: string; prefeitura?: unknown } = { configurado: false, detalhes: {} }
  try {
    const fi = await asaasApi<Record<string, unknown>>('/fiscalInfo/')
    out.detalhes = {
      inscricaoMunicipal: fi.municipalInscription ?? null, simplesNacional: fi.simplesNacional ?? null, cnae: fi.cnae ?? null,
      regimeEspecial: fi.specialTaxRegime ?? null, itemListaServico: fi.serviceListItem ?? null, serieRps: fi.rpsSerie ?? null,
      proximoRps: fi.rpsNumber ?? null, email: fi.email ?? null,
    }
    out.configurado = !!fi.municipalInscription
  } catch (e) { out.erro = (e as Error).message }
  try { out.prefeitura = await asaasApi('/fiscalInfo/municipalOptions') } catch { /* opcional */ }
  return out
}

export async function buscarServicos(descricao: string) {
  const r = await asaasApi<{ data?: { id: string; description: string; issTax?: number }[] }>(
    `/invoices/municipalServices?description=${encodeURIComponent(descricao)}`)
  return (r.data || []).slice(0, 30)
}

interface Invoice { id: string; status: string; number?: string | null; pdfUrl?: string | null; xmlUrl?: string | null; statusDescription?: string | null }

async function gravarInvoice(paymentId: string, inv: Invoice) {
  await pool.query(
    `UPDATE financeiro_notas SET asaas_invoice_id = $2, status = $3, numero = $4, pdf_url = $5, xml_url = $6,
       erro = CASE WHEN $3 = 'ERROR' THEN $7 ELSE NULL END, atualizado_em = now() WHERE asaas_payment_id = $1`,
    [paymentId, inv.id, inv.status, inv.number ?? null, inv.pdfUrl ?? null, inv.xmlUrl ?? null, inv.statusDescription ?? 'Erro na prefeitura']
  )
}

// Emite a nota de UM pagamento (idempotente: pagamento com nota válida não gera outra)
export async function emitirNota(paymentId: string, origem: 'automatica' | 'manual' = 'automatica') {
  const cfg = await lerConfig()
  const r = await pool.query(
    `SELECT f.asaas_payment_id, f.lead_id, f.competencia, f.valor, f.status, l.contabilidade, l.nome
       FROM financeiro_cobrancas f JOIN leads l ON l.id = f.lead_id WHERE f.asaas_payment_id = $1 LIMIT 1`, [paymentId])
  const p = r.rows[0]
  if (!p) throw new Error('Pagamento não encontrado no financeiro.')
  if (p.contabilidade !== 'atuan') throw new Error('Só clientes da Atuan têm nota emitida por aqui.')
  if (!PAGO.includes(p.status)) throw new Error('Esse pagamento ainda não foi recebido.')
  const ja = (await pool.query(`SELECT status FROM financeiro_notas WHERE asaas_payment_id = $1`, [paymentId])).rows[0]
  if (ja && !['ERROR', 'AGUARDANDO_CONFIG', 'CANCELED'].includes(ja.status)) return { jaExistia: true, status: ja.status }

  await pool.query(
    `INSERT INTO financeiro_notas (asaas_payment_id, lead_id, competencia, valor, status, origem, tentativas)
     VALUES ($1, $2, $3, $4, 'PENDENTE', $5, 1)
     ON CONFLICT (asaas_payment_id) DO UPDATE SET status = 'PENDENTE', erro = NULL, origem = $5,
       tentativas = financeiro_notas.tentativas + 1, atualizado_em = now()`,
    [paymentId, p.lead_id, p.competencia, p.valor, origem])

  if ((!cfg.servico_codigo && !cfg.servico_id) || cfg.iss == null) {
    await pool.query(`UPDATE financeiro_notas SET status = 'AGUARDANDO_CONFIG', erro = 'Falta escolher o serviço e o ISS na tela Notas fiscais.' WHERE asaas_payment_id = $1`, [paymentId])
    return { status: 'AGUARDANDO_CONFIG' }
  }
  const ref = referenciaDe(p.competencia ? new Date(p.competencia).toISOString().slice(0, 10) : null)
  const descricao = (cfg.descricao || 'Honorários contábeis referentes a {competencia}.').replace('{competencia}', ref?.extenso ?? '')
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10) // data de Brasília
  try {
    const inv = await asaasApi<Invoice>('/invoices', {
      method: 'POST',
      body: JSON.stringify({
        payment: paymentId, serviceDescription: descricao, observations: cfg.observacoes || '', value: Number(p.valor),
        deductions: 0, effectiveDate: hoje, updatePayment: false,
        ...(cfg.servico_id ? { municipalServiceId: cfg.servico_id } : { municipalServiceCode: cfg.servico_codigo }),
        municipalServiceName: cfg.servico_nome || descricao,
        taxes: { retainIss: false, iss: Number(cfg.iss), cofins: 0, csll: 0, inss: 0, ir: 0, pis: 0 },
      }),
    })
    await gravarInvoice(paymentId, inv)
    try { await gravarInvoice(paymentId, await asaasApi<Invoice>(`/invoices/${inv.id}/authorize`, { method: 'POST' })) } catch { /* fica agendada; o Asaas emite na data */ }
    return { status: 'ENVIADA' }
  } catch (e) {
    await pool.query(`UPDATE financeiro_notas SET status = 'ERROR', erro = $2, atualizado_em = now() WHERE asaas_payment_id = $1`, [paymentId, (e as Error).message])
    return { status: 'ERROR', erro: (e as Error).message }
  }
}

// Chamado pelo webhook do Asaas quando um pagamento é recebido. Nunca lança erro (o webhook não pode falhar por causa da nota).
export async function notaAutomatica(paymentId: string) {
  try {
    const cfg = await lerConfig()
    if (!cfg.ativo || !cfg.inicio) return
    const r = await pool.query(
      `SELECT 1 FROM financeiro_cobrancas f JOIN leads l ON l.id = f.lead_id
        WHERE f.asaas_payment_id = $1 AND l.contabilidade = 'atuan' AND f.status = ANY($2)
          AND coalesce(f.pago_em, f.atualizado_em) >= $3::timestamptz - interval '1 day'`, [paymentId, PAGO, cfg.inicio])
    if (!r.rows[0]) return
    await emitirNota(paymentId, 'automatica')
  } catch (e) { console.error('[nfse] automática', paymentId, (e as Error).message) }
}

// Rede de segurança: pagamento recebido depois de ligar a emissão e ainda sem nota (webhook perdido) + atualiza as em andamento
export async function rodada() {
  const cfg = await lerConfig()
  if (cfg.ativo && cfg.inicio) {
    const faltam = await pool.query(
      `SELECT f.asaas_payment_id FROM financeiro_cobrancas f JOIN leads l ON l.id = f.lead_id
        LEFT JOIN financeiro_notas n ON n.asaas_payment_id = f.asaas_payment_id
        WHERE l.contabilidade = 'atuan' AND f.status = ANY($1) AND f.pago_em >= ($2::timestamptz)::date AND n.id IS NULL
        LIMIT 20`, [PAGO, cfg.inicio])
    for (const x of faltam.rows) await emitirNota(x.asaas_payment_id, 'automatica').catch(() => null)
  }
  const andamento = await pool.query(
    `SELECT asaas_payment_id, asaas_invoice_id FROM financeiro_notas WHERE asaas_invoice_id IS NOT NULL AND NOT (status = ANY($1)) LIMIT 30`, [FINAL])
  for (const x of andamento.rows) {
    try { await gravarInvoice(x.asaas_payment_id, await asaasApi<Invoice>(`/invoices/${x.asaas_invoice_id}`)) } catch { /* tenta na próxima */ }
  }
}

// Webhook INVOICE_* do Asaas (se estiver ligado na conta)
export async function atualizarPorWebhook(inv: Invoice & { payment?: string }) {
  if (!inv?.id) return { ignored: true }
  const r = await pool.query(`SELECT asaas_payment_id FROM financeiro_notas WHERE asaas_invoice_id = $1 OR asaas_payment_id = $2 LIMIT 1`, [inv.id, inv.payment ?? ''])
  if (r.rows[0]) await gravarInvoice(r.rows[0].asaas_payment_id, inv)
  return { ok: true }
}

export async function listar() {
  const notas = await pool.query(
    `SELECT n.*, l.nome AS cliente FROM financeiro_notas n LEFT JOIN leads l ON l.id = n.lead_id ORDER BY n.criado_em DESC LIMIT 300`)
  const semNota = await pool.query(
    `SELECT f.asaas_payment_id, f.valor, f.competencia, f.pago_em, f.status, l.nome AS cliente
       FROM financeiro_cobrancas f JOIN leads l ON l.id = f.lead_id
       LEFT JOIN financeiro_notas n ON n.asaas_payment_id = f.asaas_payment_id
      WHERE l.contabilidade = 'atuan' AND f.status = ANY($1) AND n.id IS NULL
      ORDER BY f.pago_em DESC NULLS LAST LIMIT 100`, [PAGO])
  return { notas: notas.rows, semNota: semNota.rows }
}
