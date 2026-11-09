import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { salvarCnh, lerCnh } from '@/lib/cnh'

export const dynamic = 'force-dynamic'

// Público (link avulso): guarda a CNH e devolve a URL — vai junto nos dados do link (cli_cnh_arquivos)
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const ok = (await pool.query(`SELECT 1 FROM cadastro_links WHERE token = $1`, [params.token])).rows[0]
  if (!ok) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  const fd = await req.formData().catch(() => null)
  const file = fd?.get('file') as File | null
  if (!file) return NextResponse.json({ error: 'Nenhum arquivo' }, { status: 400 })
  try {
    const s = await salvarCnh(file)
    return NextResponse.json({ ok: true, nome: s.nome, url: s.url, dados: await lerCnh(s.buffer, s.mime) })
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro ao enviar' }, { status: 400 }) }
}
