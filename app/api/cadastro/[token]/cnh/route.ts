import { NextRequest, NextResponse } from 'next/server'
import { getClienteByToken, addArquivo } from '@/lib/clientes'
import { salvarCnh, lerCnh } from '@/lib/cnh'

export const dynamic = 'force-dynamic'

// Público (link do cliente): recebe a CNH de quem preenche (titular ou sócio N), anexa no cadastro e tenta ler os dados
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const c = await getClienteByToken(params.token) as { id: string } | null
  if (!c) return NextResponse.json({ error: 'Link inválido ou expirado' }, { status: 404 })
  const fd = await req.formData().catch(() => null)
  const file = fd?.get('file') as File | null
  const quem = String(fd?.get('quem') ?? 'Titular').slice(0, 40)
  if (!file) return NextResponse.json({ error: 'Nenhum arquivo' }, { status: 400 })
  try {
    const s = await salvarCnh(file)
    await addArquivo(c.id, `CNH - ${quem} - ${s.nome}`.slice(0, 200), s.url)
    return NextResponse.json({ ok: true, nome: s.nome, dados: await lerCnh(s.buffer, s.mime) })
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro ao enviar' }, { status: 400 }) }
}
