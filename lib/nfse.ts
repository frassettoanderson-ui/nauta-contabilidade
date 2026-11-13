import pool from './db'
import { asaasApi } from './asaas'
import { referenciaDe } from './referencia'
import { syncEmpresaFromNauta } from './obrigo-sync'

// ─── Nota fiscal de serviço automática (13/11/2026, usuário) ────────────────
// "Quando o cliente pagou (faturamento/cobranças), emitir a nota fiscal de serviço" — só clientes da ATUAN
// (leads.contabilidade = 'atuan'), automático. Quem emite é o próprio Asaas (módulo de Notas Fiscais da conta),
// ligado ao pagamento: POST /invoices { payment } + /authorize. A configuração fiscal da conta (inscrição
// municipal, certificado, senha da prefeitura) é feita no painel do Asaas; aqui fica só o serviço e o ISS.
// Só pagamentos a partir do momento em que a emissão automática foi ligada (nfse_config.inicio).

export interface NfseConfig {
  ativo: boolean; aprovar: boolean; inicio: string | null; servico_id: string | null; servico_codigo: string | null; servico_nome: string | null
  iss: number | null; nbs?: string | null; descricao: string; observacoes: string | null; atualizado_em: string; atualizado_por: string | null
}

const PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']
const FINAL = ['AUTHORIZED', 'CANCELED', 'ERROR', 'AGUARDANDO_CONFIG', 'PREVIA', 'DESCARTADA']
// 13/11/2026 (usuário): "não deve ter nenhuma retenção de imposto na nota" — ISS não retido e federais zerados, sempre
const SEM_RETENCAO = { retainIss: false, cofins: 0, csll: 0, inss: 0, ir: 0, pis: 0 }
const PRESTADOR = { nome: 'ATUAN CONTABILIDADE DIGITAL LTDA', cnpj: '68.561.252/0001-23', municipio: 'Imbituba/SC' }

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
       descricao = $7, observacoes = $8, atualizado_em = now(), atualizado_por = $9, aprovar = $10 WHERE id = 1`,
    [ativo, inicio, dados.servico_id ?? atual.servico_id, dados.servico_codigo ?? atual.servico_codigo,
      dados.servico_nome ?? atual.servico_nome, dados.iss ?? atual.iss, (dados.descricao ?? atual.descricao) || atual.descricao,
      dados.observacoes ?? atual.observacoes, quem, dados.aprovar ?? atual.aprovar ?? true]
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

// Traduz os erros mais comuns do Portal Nacional em o que fazer
function explicarErro(m: string) {
  if (/GW1992/.test(m)) return m + ' → No Asaas (Notas Fiscais › Configurações), mude a SÉRIE para um número entre 80000 e 89999 (ex.: 80000) e clique em Tentar de novo.'
  return m
}

interface Invoice { id: string; status: string; number?: string | null; pdfUrl?: string | null; xmlUrl?: string | null; statusDescription?: string | null }

async function gravarInvoice(paymentId: string, inv: Invoice) {
  await pool.query(
    `UPDATE financeiro_notas SET asaas_invoice_id = $2, status = $3, numero = $4, pdf_url = $5, xml_url = $6,
       erro = CASE WHEN $3 = 'ERROR' THEN $7 ELSE NULL END, atualizado_em = now() WHERE asaas_payment_id = $1`,
    [paymentId, inv.id, inv.status, inv.number ?? null, inv.pdfUrl ?? null, inv.xmlUrl ?? null, explicarErro(inv.statusDescription ?? 'Erro na prefeitura')]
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
  if (ja && !['ERROR', 'AGUARDANDO_CONFIG', 'CANCELED', 'PREVIA', 'DESCARTADA'].includes(ja.status)) return { jaExistia: true, status: ja.status }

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
    await atualizarTomador(p.lead_id)  // o que foi corrigido no cadastro vai para a nota
    const corpo = {
      serviceDescription: descricao, observations: cfg.observacoes || '', value: Number(p.valor),
      deductions: 0, effectiveDate: hoje, updatePayment: false,
      ...(cfg.servico_id ? { municipalServiceId: cfg.servico_id } : { municipalServiceCode: cfg.servico_codigo }),
      municipalServiceName: cfg.servico_nome || descricao,
      taxes: { ...SEM_RETENCAO, iss: Number(cfg.iss) },
    }
    // 13/11/2026: nova tentativa reaproveita a nota que já existe no Asaas (atualiza e manda de novo) — não cria nota duplicada
    const antiga = (await pool.query(`SELECT asaas_invoice_id FROM financeiro_notas WHERE asaas_payment_id = $1`, [paymentId])).rows[0]?.asaas_invoice_id
    let inv: Invoice | null = null
    // 13/11/2026: nota que deu erro no Portal guarda a série antiga da DPS → cancela no Asaas e cria uma nova (com a série atual)
    if (antiga) { try { await asaasApi(`/invoices/${antiga}/cancel`, { method: 'POST' }) } catch { /* já estava com erro/cancelada */ } }
    if (!inv) inv = await asaasApi<Invoice>('/invoices', { method: 'POST', body: JSON.stringify({ payment: paymentId, ...corpo }) })
    await gravarInvoice(paymentId, inv)
    try { await gravarInvoice(paymentId, await asaasApi<Invoice>(`/invoices/${inv.id}/authorize`, { method: 'POST' })) }
    catch (e) {
      const msg = (e as Error).message
      await pool.query(`UPDATE financeiro_notas SET status = 'ERROR', erro = $2, atualizado_em = now() WHERE asaas_payment_id = $1`, [paymentId, msg])
      return { status: 'ERROR', erro: msg }
    }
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
    if (cfg.aprovar) { await criarPrevia(paymentId); return }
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
    for (const x of faltam.rows) await (cfg.aprovar ? criarPrevia(x.asaas_payment_id) : emitirNota(x.asaas_payment_id, 'automatica')).catch(() => null)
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
    `SELECT n.*, coalesce(c.emp_nome, l.nome) AS cliente, c.id AS cliente_id FROM financeiro_notas n LEFT JOIN leads l ON l.id = n.lead_id
       LEFT JOIN clientes c ON c.lead_id = l.id ORDER BY n.criado_em DESC LIMIT 300`)
  const semNota = await pool.query(
    `SELECT f.asaas_payment_id, f.valor, f.competencia, f.pago_em, f.status, coalesce(c.emp_nome, l.nome) AS cliente, c.id AS cliente_id
       FROM financeiro_cobrancas f JOIN leads l ON l.id = f.lead_id LEFT JOIN clientes c ON c.lead_id = l.id
       LEFT JOIN financeiro_notas n ON n.asaas_payment_id = f.asaas_payment_id
      WHERE l.contabilidade = 'atuan' AND f.status = ANY($1) AND n.id IS NULL
      ORDER BY f.pago_em DESC NULLS LAST LIMIT 100`, [PAGO])
  return { notas: notas.rows, semNota: semNota.rows }
}

// ─── Prévia (13/11/2026, usuário: "me mostre uma prévia da nota, nesse primeiro momento, pra eu ver se está certo") ───
interface Tomador { nome: string; doc: string; email: string | null; endereco: string | null; bairro: string | null; cep: string | null; cidade: string | null }
async function tomadorDoLead(leadId: string): Promise<Tomador & { customerId: string | null }> {
  const r = await pool.query(
    `SELECT l.nome, l.email, l.asaas_customer_id, c.emp_nome, c.emp_cnpj, c.cli_cpf, c.cli_nome_completo, c.emp_email, c.emp_endereco,
            c.emp_bairro, c.emp_cep, c.emp_cidade_estado, c.cli_endereco, c.cli_bairro, c.cli_cep, c.cli_cidade_estado
       FROM leads l LEFT JOIN clientes c ON c.lead_id = l.id WHERE l.id = $1 LIMIT 1`, [leadId])
  const x = r.rows[0] || {}
  const pj = String(x.emp_cnpj || '').replace(/\D/g, '').length === 14
  return {
    customerId: x.asaas_customer_id || null,
    nome: (pj ? x.emp_nome : x.cli_nome_completo || x.emp_nome) || x.nome || '',
    doc: String((pj ? x.emp_cnpj : x.cli_cpf) || x.emp_cnpj || '').replace(/\D/g, ''),
    email: x.emp_email || x.email || null,
    endereco: (pj ? x.emp_endereco : x.cli_endereco || x.emp_endereco) || null,
    bairro: (pj ? x.emp_bairro : x.cli_bairro || x.emp_bairro) || null,
    cep: String((pj ? x.emp_cep : x.cli_cep || x.emp_cep) || '').replace(/\D/g, '') || null,
    cidade: (pj ? x.emp_cidade_estado : x.cli_cidade_estado || x.emp_cidade_estado) || null,
  }
}

// Leva os dados atuais do cadastro (o que foi corrigido na ficha) para o cliente do Asaas, que é o tomador da nota
async function atualizarTomador(leadId: string) {
  const t = await tomadorDoLead(leadId)
  if (!t.customerId) return
  const m = /^(.*?)[,\s]+(\d+[A-Za-z]?|s\/?n)\b(.*)$/i.exec(t.endereco || '')
  await asaasApi(`/customers/${t.customerId}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: t.nome || undefined, cpfCnpj: t.doc || undefined, email: t.email || undefined,
      address: (m ? m[1] : t.endereco) || undefined, addressNumber: m ? m[2] : undefined,
      complement: m && m[3] ? m[3].replace(/^[\s,-]+/, '') || undefined : undefined,
      province: t.bairro || undefined, postalCode: t.cep || undefined, notificationDisabled: true,
    }),
  })
}

export async function previa(paymentId: string) {
  const cfg = await lerConfig()
  const r = await pool.query(
    `SELECT f.asaas_payment_id, f.lead_id, f.competencia, f.valor, f.pago_em, f.status FROM financeiro_cobrancas f WHERE f.asaas_payment_id = $1`, [paymentId])
  const p = r.rows[0]
  if (!p) throw new Error('Pagamento não encontrado.')
  const t = await tomadorDoLead(p.lead_id)
  const ref = referenciaDe(p.competencia ? new Date(p.competencia).toISOString().slice(0, 10) : null)
  const valor = Number(p.valor || 0)
  const iss = cfg.iss == null ? null : Number(cfg.iss)
  const avisos: string[] = []
  if (t.doc.length !== 14 && t.doc.length !== 11) avisos.push('Cliente sem CNPJ/CPF válido no cadastro.')
  if (!t.cep) avisos.push('Cliente sem CEP no cadastro.')
  if (!t.endereco) avisos.push('Cliente sem endereço no cadastro.')
  if (!cfg.servico_codigo && !cfg.servico_id) avisos.push('Falta o serviço municipal na configuração.')
  if (iss == null) avisos.push('Falta a alíquota do ISS na configuração.')
  return {
    prestador: PRESTADOR,
    tomador: { nome: t.nome, doc: t.doc, email: t.email, endereco: t.endereco, bairro: t.bairro, cep: t.cep, cidade: t.cidade },
    servico: { codigo: cfg.servico_codigo, nome: cfg.servico_nome, nbs: cfg.nbs ?? null, descricao: (cfg.descricao || '').replace('{competencia}', ref?.extenso ?? '') },
    competencia: ref?.extenso ?? null, pagoEm: p.pago_em, valor,
    iss: { aliquota: iss, valor: iss == null || iss === 0 ? null : Math.round(valor * iss) / 100, retido: false, noSimples: iss === 0 },
    retencoes: 'Nenhuma (ISS não retido; IR, PIS, COFINS, CSLL e INSS = 0)',
    liquido: valor, avisos,
  }
}

export async function criarPrevia(paymentId: string) {
  const r = await pool.query(
    `SELECT f.lead_id, f.competencia, f.valor FROM financeiro_cobrancas f JOIN leads l ON l.id = f.lead_id
      WHERE f.asaas_payment_id = $1 AND l.contabilidade = 'atuan'`, [paymentId])
  const p = r.rows[0]
  if (!p) return
  await pool.query(
    `INSERT INTO financeiro_notas (asaas_payment_id, lead_id, competencia, valor, status, origem)
     VALUES ($1, $2, $3, $4, 'PREVIA', 'automatica') ON CONFLICT (asaas_payment_id) DO NOTHING`,
    [paymentId, p.lead_id, p.competencia, p.valor])
}

export async function descartar(paymentId: string) {
  await pool.query(`UPDATE financeiro_notas SET status = 'DESCARTADA', atualizado_em = now() WHERE asaas_payment_id = $1 AND status = 'PREVIA'`, [paymentId])
  return { ok: true }
}

// 13/11/2026 (usuário: "quando clico na empresa dá não encontrada"): a ficha do Obrigô depende do perfil (Atuan × Nauta).
// O cadastro do cliente para a nota abre na própria tela de notas: lê e grava no cadastro do ERP e sobe para o Obrigô.
export async function lerCadastro(clienteId: string) {
  const r = await pool.query(
    `SELECT id, emp_nome, emp_fantasia, emp_cnpj, emp_email, emp_endereco, emp_bairro, emp_cep, emp_cidade_estado,
            cli_nome_completo, cli_cpf, cli_email FROM clientes WHERE id = $1`, [clienteId])
  if (!r.rows[0]) throw new Error('Cadastro do cliente não encontrado.')
  return r.rows[0]
}

export async function salvarCadastro(clienteId: string, d: Record<string, string | null>) {
  const campos = ['emp_nome', 'emp_fantasia', 'emp_cnpj', 'emp_email', 'emp_endereco', 'emp_bairro', 'emp_cep', 'emp_cidade_estado',
    'cli_nome_completo', 'cli_cpf', 'cli_email']
  const sets: string[] = []; const vals: unknown[] = [clienteId]
  for (const c of campos) if (c in d) { vals.push(d[c] === '' ? null : d[c]); sets.push(`${c} = $${vals.length}`) }
  if (!sets.length) return lerCadastro(clienteId)
  await pool.query(`UPDATE clientes SET ${sets.join(', ')}, atualizado_em = now() WHERE id = $1`, vals)
  await syncEmpresaFromNauta(clienteId)  // a ficha do Obrigô acompanha
  return lerCadastro(clienteId)
}
