// Ponte ERP → Obrigô: avisa a API do Obrigô para subir o cadastro (link público, tela antiga,
// conclusão de onboarding) para a Empresa correspondente. Server-to-server, fire-and-forget:
// nunca bloqueia nem quebra o fluxo do ERP — falha só vai pro log.
import pool from './db'
import path from 'path'
import { readFile } from 'fs/promises'
import { empresaAtivaId } from './tenant'

const OBRIGO_API = (process.env.OBRIGO_API_URL || 'http://127.0.0.1:4002').replace(/\/$/, '')

// Sobe o cadastro do ERP para a Empresa do Obrigô. Retorna o id da Empresa (ou null se falhar).
export async function syncEmpresaFromNauta(nautaClienteId: string): Promise<string | null> {
  const secret = process.env.SSO_GESTOROA_SECRET
  if (!secret || !nautaClienteId) return null
  try {
    const r = await fetch(`${OBRIGO_API}/api/v1/interno/sync-from-nauta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
      body: JSON.stringify({ nautaClienteId }),
    })
    if (!r.ok) { console.error('[obrigo-sync] resposta', r.status, await r.text().catch(() => '')); return null }
    const j = await r.json().catch(() => null)
    return (j?.data?.empresaId as string) ?? null
  } catch (e) {
    console.error('[obrigo-sync] falha ao sincronizar', nautaClienteId, (e as Error).message)
    return null
  }
}

// Garante o registro `clientes` do ERP para o lead (cria mínimo a partir do lead se não existir).
async function ensureClienteForLead(leadId: string): Promise<string | null> {
  const ex = await pool.query('SELECT id FROM clientes WHERE lead_id = $1 LIMIT 1', [leadId])
  if (ex.rows[0]?.id) return ex.rows[0].id
  const empresaId = await empresaAtivaId()
  const l = await pool.query('SELECT nome, email, whatsapp FROM leads WHERE id = $1', [leadId])
  const lead = l.rows[0]
  if (!lead) return null
  const ins = await pool.query(
    `INSERT INTO clientes (lead_id, empresa_id, cli_nome_completo, cli_email, emp_telefone)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [leadId, empresaId, lead.nome ?? null, lead.email ?? null, lead.whatsapp ?? null]
  )
  return ins.rows[0]?.id ?? null
}

// Anexa um arquivo (contrato assinado, comprovante) aos Arquivos anexos da empresa do Obrigô.
export async function anexarNoObrigo(nautaClienteId: string, nomeArquivo: string, mime: string, buffer: Buffer): Promise<boolean> {
  const secret = process.env.SSO_GESTOROA_SECRET
  if (!secret || !nautaClienteId || !buffer?.length) return false
  try {
    const fd = new FormData()
    fd.append('nautaClienteId', nautaClienteId)
    fd.append('nomeArquivo', nomeArquivo)
    fd.append('arquivo', new Blob([new Uint8Array(buffer)], { type: mime || 'application/octet-stream' }), nomeArquivo)
    const r = await fetch(`${OBRIGO_API}/api/v1/interno/anexo-from-nauta`, {
      method: 'POST', headers: { 'x-internal-secret': secret }, body: fd,
    })
    if (!r.ok) { console.error('[obrigo-sync] anexo resposta', r.status, await r.text().catch(() => '')); return false }
    return true
  } catch (e) {
    console.error('[obrigo-sync] falha ao anexar', nautaClienteId, (e as Error).message)
    return false
  }
}

// Anexa o contrato assinado de um contrato do ERP (por lead): baixa o PDF assinado e envia ao Obrigô.
// Sem PDF assinado (ex.: assinatura manual sem upload), anexa o PDF gerado pelo sistema.
export async function anexarContratoAssinadoDoLead(leadId: string): Promise<boolean> {
  try {
    const r = await pool.query(
      `SELECT cliente_id, autentique_url, assinado_url, pdf_url FROM contratos
        WHERE lead_id = $1 AND status = 'assinado' ORDER BY atualizado_em DESC NULLS LAST LIMIT 1`, [leadId])
    const row = r.rows[0]
    if (!row?.cliente_id) return false
    const assinado: string | null = row.autentique_url || row.assinado_url || null
    const url: string | null = assinado || row.pdf_url || null
    if (!url) return false
    let buf: Buffer, mime: string
    const local = /^\/api\/sistema\/arquivo\/([^/?#]+)$/.exec(url)
    if (local) {
      // arquivo guardado no próprio ERP (uploads-private) — lê do disco (a rota exige login)
      const nome = path.basename(decodeURIComponent(local[1]))
      buf = await readFile(path.join(process.cwd(), 'uploads-private', nome))
      const ext = path.extname(nome).toLowerCase()
      mime = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream'
    } else {
      const resp = await fetch(url.startsWith('http') ? url : `${process.env.NEXTAUTH_URL || 'http://127.0.0.1:3000'}${url}`)
      if (!resp.ok) { console.error('[obrigo-sync] baixar contrato assinado', resp.status); return false }
      buf = Buffer.from(await resp.arrayBuffer())
      mime = resp.headers.get('content-type') || 'application/pdf'
    }
    const ext = mime.includes('png') ? 'png' : mime.includes('jpeg') ? 'jpg' : 'pdf'
    return await anexarNoObrigo(row.cliente_id, `${assinado ? 'Contrato assinado' : 'Contrato'}.${ext}`, mime, buf)
  } catch (e) {
    console.error('[obrigo-sync] anexarContratoAssinadoDoLead', leadId, (e as Error).message)
    return false
  }
}

// Idem, mas identificando o contrato pelo id do documento no Autentique (usado no webhook).
export async function anexarContratoAssinadoPorAutentiqueId(autentiqueId: string): Promise<void> {
  try {
    const r = await pool.query('SELECT cliente_id, autentique_url FROM contratos WHERE autentique_id = $1 LIMIT 1', [autentiqueId])
    const row = r.rows[0]
    if (!row?.cliente_id || !row?.autentique_url) return
    const resp = await fetch(row.autentique_url as string)
    if (!resp.ok) { console.error('[obrigo-sync] baixar contrato (webhook)', resp.status); return }
    const buf = Buffer.from(await resp.arrayBuffer())
    await anexarNoObrigo(row.cliente_id, 'Contrato assinado.pdf', resp.headers.get('content-type') || 'application/pdf', buf)
  } catch (e) {
    console.error('[obrigo-sync] anexarContratoAssinadoPorAutentiqueId', autentiqueId, (e as Error).message)
  }
}

// Garante que exista a Empresa no Obrigô para o lead e devolve o id (pra abrir a ficha).
export async function ensureEmpresaObrigo(leadId: string): Promise<string | null> {
  const clienteId = await ensureClienteForLead(leadId)
  if (!clienteId) return null
  return syncEmpresaFromNauta(clienteId)
}

// Conveniência: dado um lead, resolve o cliente vinculado e sincroniza.
export async function syncEmpresaFromLead(leadId: string): Promise<void> {
  try {
    const r = await pool.query('SELECT id FROM clientes WHERE lead_id = $1 LIMIT 1', [leadId])
    const id = r.rows[0]?.id
    if (id) await syncEmpresaFromNauta(id)
  } catch (e) {
    console.error('[obrigo-sync] falha ao resolver cliente do lead', leadId, (e as Error).message)
  }
}

// 13/11/2026: botão "Enviar para o Societário" do Onboarding → card novo na coluna "Formulário" do Kanban do Societário.
export async function enviarSocietarioObrigo(leadId: string, servico: string, observacao: string, ator: string):
  Promise<{ ok: true; codigo?: string; jaExistia: boolean } | { ok: false; erro: string }> {
  const secret = process.env.SSO_GESTOROA_SECRET
  if (!secret) return { ok: false, erro: 'Integração com o Obrigô não configurada.' }
  const clienteId = await ensureClienteForLead(leadId)
  if (!clienteId) return { ok: false, erro: 'Cadastro do cliente não encontrado.' }
  await syncEmpresaFromNauta(clienteId)
  try {
    const r = await fetch(`${OBRIGO_API}/api/v1/interno/societario-from-nauta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
      body: JSON.stringify({ nautaClienteId: clienteId, servico, observacao, ator }),
    })
    const j = await r.json().catch(() => null)
    if (!r.ok) return { ok: false, erro: j?.error?.message || j?.message || `Obrigô respondeu ${r.status}` }
    return { ok: true, codigo: j?.data?.codigo, jaExistia: !!j?.data?.jaExistia }
  } catch (e) {
    return { ok: false, erro: (e as Error).message }
  }
}

// 16/11/2026 (usuário): Nauta — abertura de MEI vai para o cadastro de MEI do Obrigô (módulo MEI), junto com os outros.
// Garante a empresa no Obrigô (sync) e pede ao Obrigô para criar o MEI (não duplica). Devolve uma frase para a tela.
export async function enviarParaMeiObrigo(leadId: string): Promise<{ ok: boolean; msg: string }> {
  try {
    await syncEmpresaFromLead(leadId)
    const r = await fetch(`${OBRIGO_API}/api/v1/interno/mei-from-nauta`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.SSO_GESTOROA_SECRET || '' },
      body: JSON.stringify({ nautaLeadId: leadId }),
    })
    if (r.ok) return { ok: true, msg: 'enviado ao cadastro de MEI' }
    console.error('[obrigo-sync] MEI', r.status, await r.text().catch(() => ''))
    return { ok: false, msg: `MEI não criado (${r.status})` }
  } catch (e) {
    console.error('[obrigo-sync] MEI', (e as Error).message)
    return { ok: false, msg: 'MEI não criado' }
  }
}
