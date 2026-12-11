import pool from './db'

// ─── Financeiro › Notas Fiscais (11/12/2026, usuário) ────────────────────────
// "emissor de nota fiscal de serviço, tanto da Atuan como da Nauta — já temos o motor pronto, pode usar ele".
// Quem emite é o motor fiscal da HolyTech (emissor-fiscal, PHP, VPS 89.117.79.163, Padrão Nacional da NFS-e),
// alcançado por túnel SSH (EMISSOR_URL). O ERP só fala HTTP com ele; certificado e senhas ficam no motor.
// Só a Atuan emite por aqui (11/12/2026, usuário). As notas automáticas do Asaas (lib/nfse.ts) seguem à parte.

export const EMITENTES: Record<string, { cnpj: string; razao: string; municipio: string }> = {
  atuan: { cnpj: '68561252000123', razao: 'ATUAN CONTABILIDADE DIGITAL LTDA', municipio: '4207304' },
  // 11/12/2026 (usuário): só a Atuan emite por aqui; a Nauta não precisa
}

// Padrão das notas (o mesmo da nota modelo / config das notas do Asaas): 17.02.02 + NBS 1.1806.40.00, sem retenção
export const PADRAO = {
  codigo: '170202',
  nbs: '118064000',
  descricao: 'Serviços contábeis referentes a {competencia}.',
}

type RespostaMotor = { http: number; dados: Record<string, unknown> }
const texto = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
const erroDo = (r: RespostaMotor) => texto(r.dados.motivo) || texto(r.dados.erro) || texto(r.dados.error) || `o emissor respondeu com erro ${r.http}`

export function motorConfigurado() {
  return !!(process.env.EMISSOR_URL && process.env.EMISSOR_CHAVE)
}

/** Chama o motor. Lança Error só quando não há resposta (rede, tempo esgotado). */
async function chamar(caminho: string, corpo: Record<string, unknown>, timeoutMs = 90_000): Promise<RespostaMotor> {
  const base = (process.env.EMISSOR_URL ?? '').replace(/\/+$/, '')
  const chave = process.env.EMISSOR_CHAVE
  if (!base || !chave) throw new Error('O emissor fiscal não está configurado neste servidor.')
  const res = await fetch(base + caminho, {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  const dados = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { http: res.status, dados }
}

// 11/12/2026 (usuário: "importar as 34 notas e deixar tudo na tela"): além das emitidas aqui, a lista mostra AO VIVO
// as notas automáticas do Asaas (financeiro_notas; a conta do Asaas é da Atuan, então TODAS, mesmo de cliente do perfil Nauta), com id "asaas:<id>" — as próximas automáticas também aparecem.
const STATUS_ASAAS: Record<string, string> = { AUTHORIZED: 'AUTORIZADA', CANCELED: 'CANCELADA', ERROR: 'REJEITADA', CANCELLATION_DENIED: 'AUTORIZADA' }
export async function listar(empresaId: string) {
  const proprias = (await pool.query(`SELECT *, 'motor' AS origem FROM notas_servico WHERE empresa_id = $1 ORDER BY criado_em DESC LIMIT 500`, [empresaId])).rows
  const asaas = (await pool.query(
    `SELECT n.*, c.emp_cnpj, c.cli_cpf, c.emp_nome, c.cli_nome_completo, l.nome AS lead_nome, coalesce(c.emp_email, l.email) AS email
       FROM financeiro_notas n JOIN leads l ON l.id = n.lead_id
       LEFT JOIN LATERAL (SELECT * FROM clientes c WHERE c.lead_id = l.id ORDER BY (c.empresa_id = $1) DESC LIMIT 1) c ON true
      WHERE n.asaas_invoice_id IS NOT NULL AND n.status NOT IN ('PREVIA', 'DESCARTADA')
      ORDER BY n.criado_em DESC LIMIT 500`, [empresaId])).rows
  const doAsaas = asaas.map(n => {
    const cnpj = String(n.emp_cnpj || '').replace(/\D/g, '')
    const pj = cnpj.length === 14
    return {
      id: `asaas:${n.id}`, origem: 'asaas', status: STATUS_ASAAS[n.status] ?? 'PROCESSANDO', numero: n.numero, chave: null, pdf_url: n.pdf_url,
      tomador_nome: (pj ? n.emp_nome : n.cli_nome_completo || n.emp_nome) || n.lead_nome, tomador_doc: pj ? cnpj : String(n.cli_cpf || '').replace(/\D/g, ''),
      tomador_email: n.email, valor: n.valor, competencia: n.competencia, emitida_em: n.status === 'AUTHORIZED' ? n.atualizado_em : null,
      criado_em: n.criado_em, criado_por: n.origem === 'manual' ? 'Asaas (manual)' : 'Asaas (automática)', motivo: n.erro, ambiente: 1,
      cancelada_em: n.status === 'CANCELED' ? n.atualizado_em : null,
    }
  })
  return [...proprias, ...doAsaas].sort((a, b) => (Number(b.numero) || 1e9) - (Number(a.numero) || 1e9) || String(b.criado_em).localeCompare(String(a.criado_em)))
}

/** Cancela no Asaas uma nota automática de lá (o status final chega pela rodada/webhook das notas do Asaas). */
export async function cancelarAsaas(notaId: string, empresaId: string) {
  const { asaasApi } = await import('./asaas')
  const n = (await pool.query(
    `SELECT n.* FROM financeiro_notas n WHERE n.id = $1 AND EXISTS (SELECT 1 FROM empresas e WHERE e.id = $2 AND e.slug = 'atuan')`, [notaId, empresaId])).rows[0]
  if (!n?.asaas_invoice_id) throw new Error('Nota do Asaas não encontrada.')
  if (n.status !== 'AUTHORIZED') throw new Error('Só nota autorizada pode ser cancelada.')
  const inv = await asaasApi<{ status?: string }>(`/invoices/${n.asaas_invoice_id}/cancel`, { method: 'POST' })
  await pool.query(`UPDATE financeiro_notas SET status = $2, atualizado_em = now() WHERE id = $1`, [notaId, inv?.status || 'PROCESSING_CANCELLATION'])
  return { ok: true }
}

// Tomadores: clientes do perfil ativo, com o documento que vai na nota (CNPJ da empresa; sem CNPJ, o CPF do cliente)
export async function tomadores(empresaId: string) {
  const r = await pool.query(
    `SELECT id, emp_nome, emp_fantasia, emp_cnpj, emp_email, cli_nome_completo, cli_cpf, cli_email, situacao
       FROM clientes WHERE empresa_id = $1 ORDER BY coalesce(nullif(emp_nome, ''), cli_nome_completo)`, [empresaId])
  return r.rows.map(c => {
    const cnpj = String(c.emp_cnpj || '').replace(/\D/g, '')
    const pj = cnpj.length === 14
    return {
      id: c.id,
      nome: (pj ? c.emp_nome : c.cli_nome_completo || c.emp_nome) || '',
      fantasia: c.emp_fantasia || null,
      doc: pj ? cnpj : String(c.cli_cpf || '').replace(/\D/g, ''),
      email: (pj ? c.emp_email : c.cli_email || c.emp_email) || null,
      situacao: c.situacao || null,
    }
  }).filter(t => t.nome)
}

export interface NovaNota {
  clienteId?: string | null; tomadorDoc: string; tomadorNome: string; tomadorEmail?: string | null
  valor: number; descricao: string; codigo: string; nbs?: string | null; competencia?: string | null
}

export function lerNota(b: Record<string, unknown>): NovaNota {
  return {
    clienteId: b.clienteId ? String(b.clienteId) : null,
    tomadorDoc: String(b.tomadorDoc ?? ''), tomadorNome: String(b.tomadorNome ?? ''), tomadorEmail: b.tomadorEmail ? String(b.tomadorEmail) : null,
    valor: Number(b.valor), descricao: String(b.descricao ?? ''), codigo: String(b.codigo ?? ''), nbs: b.nbs ? String(b.nbs) : null,
    competencia: b.competencia ? String(b.competencia) : null,
  }
}

export function validar(n: NovaNota): string | null {
  const doc = n.tomadorDoc.replace(/\D/g, '')
  if (doc && doc.length !== 11 && doc.length !== 14) return 'CPF/CNPJ do tomador inválido.'
  if (!doc) return 'Informe o CPF ou CNPJ do tomador.'
  if (!n.tomadorNome.trim()) return 'Informe o nome do tomador.'
  if (!(n.valor > 0)) return 'Informe o valor da nota.'
  if (!n.descricao.trim()) return 'Informe a descrição do serviço.'
  if (n.codigo.replace(/\D/g, '').length !== 6) return 'O código do serviço (cTribNac) tem 6 dígitos (ex.: 17.02.02).'
  const nbs = (n.nbs || '').replace(/\D/g, '')
  if (nbs && nbs.length !== 9) return 'A NBS tem 9 dígitos (ex.: 1.1806.40.00).'
  return null
}

export async function criar(empresaId: string, emitenteCnpj: string, n: NovaNota, quem: string) {
  const r = await pool.query(
    `INSERT INTO notas_servico (empresa_id, emitente_cnpj, cliente_id, tomador_doc, tomador_nome, tomador_email, valor, descricao,
        codigo_servico, nbs, competencia, status, criado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PROCESSANDO',$12) RETURNING id`,
    [empresaId, emitenteCnpj, n.clienteId || null, n.tomadorDoc.replace(/\D/g, ''), n.tomadorNome.trim(), n.tomadorEmail?.trim() || null,
      Math.round(n.valor * 100) / 100, n.descricao.trim(), n.codigo.replace(/\D/g, ''), (n.nbs || '').replace(/\D/g, '') || null,
      n.competencia || null, quem])
  return r.rows[0].id as string
}

/**
 * Emite a nota gravada como PROCESSANDO e deixa num estado final legível:
 * AUTORIZADA, REJEITADA (motivo da Receita) ou SEM_RESPOSTA (pode ter sido emitida: conferir antes de tentar de novo).
 */
export async function emitir(id: string) {
  const n = (await pool.query(`SELECT * FROM notas_servico WHERE id = $1`, [id])).rows[0]
  if (!n) throw new Error('Nota não encontrada.')
  const doc = String(n.tomador_doc || '')
  try {
    const r = await chamar('/v1/nfse/emitir', {
      emitente: n.emitente_cnpj,
      servico: {
        valor: Number(n.valor), descricao: n.descricao, item_lista_servico: n.codigo_servico, ...(n.nbs ? { nbs: n.nbs } : {}),
        aliquota_iss: 0, pct_tributos_sn: 0, iss_retido: false, codigo_municipio_prestacao: '4207304',
      },
      tomador: doc ? { [doc.length === 14 ? 'cnpj' : 'cpf']: doc, nome: n.tomador_nome, ...(n.tomador_email ? { email: n.tomador_email } : {}) } : {},
    })
    const st = texto(r.dados.status)
    if (st === 'autorizado') {
      const xml = texto(r.dados.xml)
      const nNFSe = /<nNFSe>(\d+)<\/nNFSe>/.exec(xml)?.[1] || null
      const amb = /<tpAmb>(\d)<\/tpAmb>/.exec(xml)?.[1]
      await pool.query(
        `UPDATE notas_servico SET status = 'AUTORIZADA', numero = $2, numero_dps = $3, chave = $4, motivo = NULL, emitida_em = now(),
            ambiente = $5, tentativas = tentativas + 1 WHERE id = $1`,
        [id, nNFSe, texto(r.dados.numero) || null, texto(r.dados.chave) || null, amb ? Number(amb) : null])
    } else {
      await pool.query(`UPDATE notas_servico SET status = 'REJEITADA', motivo = $2, tentativas = tentativas + 1 WHERE id = $1`,
        [id, erroDo(r).slice(0, 2000)])
    }
  } catch (e) {
    // Conexão recusada = o pedido nem chegou ao motor (nada foi emitido): pode tentar de novo sem conferir
    const codigo = (e as { cause?: { code?: string } })?.cause?.code
    if (codigo === 'ECONNREFUSED' || codigo === 'ENOTFOUND' || (e as Error).message?.includes('não está configurado')) {
      await pool.query(`UPDATE notas_servico SET status = 'REJEITADA', tentativas = tentativas + 1, motivo = $2 WHERE id = $1`,
        [id, 'O motor fiscal está fora do ar; nada foi emitido. Tente de novo em instantes.'])
      return (await pool.query(`SELECT * FROM notas_servico WHERE id = $1`, [id])).rows[0]
    }
    await pool.query(
      `UPDATE notas_servico SET status = 'SEM_RESPOSTA', tentativas = tentativas + 1,
          motivo = 'O emissor não respondeu a tempo. A nota pode ter sido emitida: confira no Emissor Nacional (gov.br/nfse) antes de tentar de novo.'
        WHERE id = $1`, [id])
  }
  return (await pool.query(`SELECT * FROM notas_servico WHERE id = $1`, [id])).rows[0]
}

/** Trava contra clique duplo: só sai de REJEITADA/SEM_RESPOSTA para PROCESSANDO uma vez. */
export async function marcarParaTentar(id: string, empresaId: string) {
  const r = await pool.query(
    `UPDATE notas_servico SET status = 'PROCESSANDO' WHERE id = $1 AND empresa_id = $2 AND status IN ('REJEITADA', 'SEM_RESPOSTA') RETURNING id`,
    [id, empresaId])
  return !!r.rows[0]
}

export async function obter(id: string, empresaId: string) {
  return (await pool.query(`SELECT * FROM notas_servico WHERE id = $1 AND empresa_id = $2`, [id, empresaId])).rows[0] || null
}

export async function atualizar(id: string, empresaId: string, n: NovaNota) {
  await pool.query(
    `UPDATE notas_servico SET cliente_id = $3, tomador_doc = $4, tomador_nome = $5, tomador_email = $6, valor = $7, descricao = $8,
        codigo_servico = $9, nbs = $10, competencia = $11
      WHERE id = $1 AND empresa_id = $2 AND status IN ('REJEITADA', 'SEM_RESPOSTA')`,
    [id, empresaId, n.clienteId || null, n.tomadorDoc.replace(/\D/g, ''), n.tomadorNome.trim(), n.tomadorEmail?.trim() || null,
      Math.round(n.valor * 100) / 100, n.descricao.trim(), n.codigo.replace(/\D/g, ''), (n.nbs || '').replace(/\D/g, '') || null, n.competencia || null])
}

/** Nota rejeitada nunca existiu na Receita: pode sair da lista. */
export async function excluirRejeitada(id: string, empresaId: string) {
  const r = await pool.query(`DELETE FROM notas_servico WHERE id = $1 AND empresa_id = $2 AND status = 'REJEITADA' RETURNING id`, [id, empresaId])
  return !!r.rows[0]
}

/** Cancela na Receita (evento do Padrão Nacional). Recusa ou falta de resposta deixam a nota AUTORIZADA. */
export async function cancelar(id: string, empresaId: string, justificativa: string, codigoMotivo: number, quem: string) {
  const n = await obter(id, empresaId)
  if (!n) throw new Error('Nota não encontrada.')
  if (n.status !== 'AUTORIZADA') throw new Error('Só nota autorizada pode ser cancelada.')
  if (!n.chave) throw new Error('Esta nota não tem chave de acesso.')
  try {
    const r = await chamar('/v1/nfse/cancelar', {
      emitente: n.emitente_cnpj, chave: n.chave, numero: n.numero, justificativa, codigo_motivo: codigoMotivo, municipio: '4207304',
    })
    if (texto(r.dados.status) !== 'cancelado') return { erro: erroDo(r) }
  } catch {
    return { erro: 'O emissor não respondeu a tempo. O cancelamento pode ter sido feito: confira no Emissor Nacional antes de tentar de novo.' }
  }
  await pool.query(
    `UPDATE notas_servico SET status = 'CANCELADA', cancelada_em = now(), cancelada_por = $3, cancel_motivo = $4 WHERE id = $1 AND empresa_id = $2`,
    [id, empresaId, quem, justificativa])
  return { ok: true }
}

/** Já cancelada direto no portal: só registra aqui. */
export async function registrarCancelada(id: string, empresaId: string, justificativa: string, quem: string) {
  await pool.query(
    `UPDATE notas_servico SET status = 'CANCELADA', cancelada_em = now(), cancelada_por = $3, cancel_motivo = $4
      WHERE id = $1 AND empresa_id = $2 AND status = 'AUTORIZADA'`,
    [id, empresaId, quem, `Cancelada no portal: ${justificativa}`])
}

/** DANFSE (PDF) gerado pelo motor a partir da chave. */
export async function pdf(id: string, empresaId: string): Promise<{ pdf?: Buffer; erro?: string }> {
  const n = await obter(id, empresaId)
  if (!n?.chave) return { erro: 'Esta nota não tem chave para gerar o PDF.' }
  try {
    const r = await chamar('/v1/nfse/danfse', { emitente: n.emitente_cnpj, chave: n.chave, municipio: '4207304' })
    const b64 = texto(r.dados.pdf_base64)
    if (r.http !== 200 || !b64) return { erro: erroDo(r) }
    return { pdf: Buffer.from(b64, 'base64') }
  } catch {
    return { erro: 'Não foi possível falar com o emissor fiscal.' }
  }
}
