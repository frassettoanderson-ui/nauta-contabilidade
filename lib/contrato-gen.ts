import pool from './db'
import { getClienteByLead } from './clientes'
import { buildContratoHtml, type ContratoLogos } from './contrato-html'
import { buildContratoAtuanHtml, pendenciasContratoAtuan } from './contrato-atuan-html'
import { tipoFromInteresse } from './contratos'
import { emitCrmChange } from './realtime'
import { emitirDoLead } from './integracoes'
import { CONTRATADAS, contratadaDoLead } from './contratada'
import { writeFile, mkdir, readFile } from 'fs/promises'
import path from 'path'
import { exec } from 'child_process'
import { promisify } from 'util'

const execP = promisify(exec)
const PRIV = path.join(process.cwd(), 'uploads-private')

export async function getContratoByLead(leadId: string) {
  const res = await pool.query(`SELECT * FROM contratos WHERE lead_id = $1 ORDER BY criado_em DESC LIMIT 1`, [leadId])
  return res.rows[0] || null
}

/**
 * Assinatura MANUAL (fora da Autentique): o cliente não conseguiu assinar
 * eletronicamente, então anexamos um comprovante (imagem/PDF) e consideramos
 * o contrato assinado, liberando o onboarding. Registra a via manual de forma
 * explícita (não finge que veio da Autentique).
 */
export async function marcarAssinaturaManual(leadId: string, fileUrl: string) {
  let contrato = await getContratoByLead(leadId)
  if (!contrato) contrato = await gerarContrato(leadId) // gera o documento se ainda não existir
  await pool.query(
    `UPDATE contratos
       SET status = 'assinado',
           autentique_status = 'assinado',
           autentique_url = $1,
           assinado_url = $1,
           autentique_id = COALESCE(autentique_id, 'assinatura-manual')
     WHERE id = $2`,
    [fileUrl, contrato.id]
  )
  emitCrmChange()
  void emitirDoLead(leadId, 'contrato.assinado', { contrato: { id: contrato.id, tipo: contrato.tipo ?? null, forma: 'manual', url_assinado: null } })
  return { ok: true, contratoId: contrato.id }
}

async function loadLogos(): Promise<ContratoLogos> {
  const logos: ContratoLogos = {}
  try {
    const buf = await readFile(path.join(process.cwd(), 'public', 'logo.png'))
    logos.header = `data:image/png;base64,${buf.toString('base64')}`
  } catch {}
  try {
    const buf = await readFile(path.join(process.cwd(), 'public', 'logo-vertical.png'))
    logos.marca = `data:image/png;base64,${buf.toString('base64')}`
  } catch {}
  return logos
}

async function htmlToPdf(htmlPath: string, outDir: string): Promise<string> {
  const pdfPath = path.join(outDir, 'contrato.pdf')

  // 1ª opção: wkhtmltopdf (renderização fiel ao navegador; marca d'água em todas as páginas)
  const wk = `wkhtmltopdf --quiet --encoding utf-8 --page-size A4 -T 16 -B 14 -L 18 -R 18 "${htmlPath}" "${pdfPath}"`
  try {
    await execP(`xvfb-run -a ${wk}`, { timeout: 90000 })
    return pdfPath
  } catch {
    try {
      await execP(wk, { timeout: 90000 })
      return pdfPath
    } catch {
      // Fallback: LibreOffice
      await execP(
        `libreoffice --headless -env:UserInstallation=file://${outDir}/lo --convert-to pdf --outdir "${outDir}" "${htmlPath}"`,
        { timeout: 90000 }
      )
      return pdfPath
    }
  }
}

export async function gerarContrato(leadId: string) {
  const leadRes = await pool.query(`SELECT * FROM leads WHERE id = $1`, [leadId])
  const lead = leadRes.rows[0]
  if (!lead) throw new Error('Lead não encontrado')

  const cliente = await getClienteByLead(leadId)
  if (!cliente) throw new Error('Cadastro do cliente não encontrado')

  const tipo = tipoFromInteresse(lead.interesse)
  const logos = await loadLogos()
  const contratada = await contratadaDoLead(lead) // Nauta ou Atuan (conforme o perfil)
  // 09/11/2026: Atuan tem contrato próprio (fiança assinada, título executivo eletrônico, cobrança reforçada)
  if (contratada === 'atuan') {
    const falta = pendenciasContratoAtuan(cliente as Record<string, unknown>, lead)
    if (falta.length) throw new Error(`Para gerar o contrato da Atuan falta no cadastro: ${falta.join('; ')}.`)
  }
  const html = contratada === 'atuan'
    ? buildContratoAtuanHtml(cliente as Record<string, unknown>, lead, logos, CONTRATADAS.atuan)
    : buildContratoHtml(cliente as Record<string, unknown>, lead, logos, CONTRATADAS[contratada])

  const stamp = Date.now()
  const tmp = path.join('/tmp', `contrato-${leadId}-${stamp}`)
  await mkdir(tmp, { recursive: true })
  const htmlPath = path.join(tmp, 'contrato.html')
  await writeFile(htmlPath, html, 'utf-8')

  const pdfPath = await htmlToPdf(htmlPath, tmp)

  const pdfBuf = await readFile(pdfPath)
  await mkdir(PRIV, { recursive: true })
  const filename = `contrato-${leadId}-${stamp}.pdf`
  await writeFile(path.join(PRIV, filename), pdfBuf)
  const url = `/api/sistema/arquivo/${filename}`

  const ins = await pool.query(
    `INSERT INTO contratos (lead_id, cliente_id, tipo, status, pdf_url, contratada)
     VALUES ($1, $2, $3, 'gerado', $4, $5) RETURNING *`,
    [leadId, cliente.id, tipo, url, contratada]
  )
  emitCrmChange()
  return ins.rows[0]
}
