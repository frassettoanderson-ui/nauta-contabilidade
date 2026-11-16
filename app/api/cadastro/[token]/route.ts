import { NextRequest, NextResponse } from 'next/server'
import { getClienteByToken, saveCliente, addArquivo } from '@/lib/clientes'
import { addAtividade } from '@/lib/leads'
import pool from '@/lib/db'
import { textoOab } from '@/lib/cadastro-links'

export const dynamic = 'force-dynamic'

// Público (sem login) — preenchimento pelo próprio cliente via link provisório

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const c = await getClienteByToken(params.token)
  if (!c) return NextResponse.json({ error: 'Link inválido ou expirado' }, { status: 404 })
  // Não expõe senhas de certificado nem a senha gov.br
  const rest: Record<string, unknown> = { ...(c as Record<string, unknown>) }
  delete rest.cli_cert_senha
  delete rest.cli_senha_gov
  const sociosSafe = ((rest.socios as Record<string, unknown>[]) || []).map(s => {
    const sr = { ...s }; delete sr.cert_senha; delete sr.senha_gov; return sr
  })
  rest.socios = sociosSafe
  // necessidade (1ª pergunta do formulário) já marcada com o interesse do lead no comercial
  if (rest.lead_id) rest.necessidade = (await pool.query(`SELECT interesse FROM leads WHERE id = $1`, [rest.lead_id])).rows[0]?.interesse ?? null
  return NextResponse.json(rest)
}

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const existing = await getClienteByToken(params.token)
  if (!existing) return NextResponse.json({ error: 'Link inválido ou expirado' }, { status: 404 })
  const body = await req.json()
  const id = (existing as { id: string }).id
  // senha_gov do formulário público vira o campo cli_senha_gov do cadastro.
  // Se o cliente deixar em branco, mantém a senha que já estiver salva.
  const senhaGov = typeof body.senha_gov === 'string' ? body.senha_gov.trim() : ''
  delete body.senha_gov
  const necessidade = typeof body.necessidade === 'string' ? body.necessidade.trim() : ''
  delete body.necessidade
  // 16/11/2026: anexos do formulário (documento com foto / CNH e comprovante de endereço) vão para os arquivos do cliente
  const anexos: [string, string][] = [
    ...(Array.isArray(body.cli_cnh_arquivos) ? body.cli_cnh_arquivos : []).map((u: unknown, i: number) => [`${necessidade === 'Abrir MEI' ? 'Documento com foto' : 'CNH'} ${i + 1} (link)`, String(u)] as [string, string]),
    ...(Array.isArray(body.cli_comprovante_arquivos) ? body.cli_comprovante_arquivos : []).map((u: unknown, i: number) => [`Comprovante de endereço ${i + 1} (link)`, String(u)] as [string, string]),
  ]
  const oabTxt = textoOab(body.oab_info)
  delete body.cli_cnh_arquivos; delete body.cli_comprovante_arquivos; delete body.oab_info
  const payload: Record<string, unknown> = { ...body, id }
  if (senhaGov) payload.cli_senha_gov = senhaGov
  else payload.cli_senha_gov = (existing as Record<string, unknown>).cli_senha_gov ?? null
  // Garante que só atualiza o cliente do token
  await saveCliente(payload)
  for (const [nome, url] of anexos) await addArquivo(id, nome, url).catch(() => {})
  // Avisa no lead do comercial que o cliente preencheu pelo link (para gerar o contrato)
  const leadId = (existing as { lead_id?: string }).lead_id
  if (leadId) {
    let obs = ''
    if (necessidade) {
      const atual = (await pool.query(`SELECT interesse FROM leads WHERE id = $1`, [leadId])).rows[0]?.interesse as string | null
      if (!atual || atual === 'Outro') {
        await pool.query(`UPDATE leads SET interesse = $2 WHERE id = $1`, [leadId, necessidade])
        void import('@/lib/contrato-auto').then(m => m.gerarContratoAutomatico(leadId))
      }
      else if (atual.toLowerCase() !== necessidade.toLowerCase()) obs = ` — ATENÇÃO: o cliente marcou "${necessidade}", no comercial está "${atual}"`
    }
    await addAtividade(leadId, `Cliente preencheu o cadastro pelo link${obs}`, 'Cliente (link)').catch(() => {})
    if (oabTxt) await addAtividade(leadId, oabTxt, 'Cliente (link)').catch(() => {})
  }
  return NextResponse.json({ ok: true })
}
