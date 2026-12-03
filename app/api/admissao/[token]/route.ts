import { NextRequest, NextResponse } from 'next/server'
import { abrirAdmissao, limparAdmissao, salvarAdmissao } from '@/lib/admissao'
import { ADM_TODOS, ADM_FILHO } from '@/lib/admissao-campos'

export const dynamic = 'force-dynamic'

// Público (sem login) — Ficha Admissional preenchida pelo cliente pelo link mandado no WhatsApp (03/12/2026)
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const r = await abrirAdmissao(params.token)
  if (!r) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  return NextResponse.json(r)
}

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 })
  const d = limparAdmissao(body as Record<string, unknown>)
  const falta = ADM_TODOS.filter(c => c.obrig && !d[c.k]).map(c => c.label)
  if (!d.adm_filhos_menores) falta.push('Filhos menores (sim/não)')
  if (d.adm_filhos_menores === 'Sim') {
    const fs = d.adm_filhos as Record<string, string>[]
    if (!fs.length) falta.push('Dados dos filhos menores')
    fs.forEach((f, i) => ADM_FILHO.filter(c => c.obrig && !f[c.k]).forEach(c => falta.push(`${c.label} (filho ${i + 1})`)))
  }
  if (falta.length) return NextResponse.json({ error: 'Preencha: ' + falta.join(', ') }, { status: 400 })
  if (!(await salvarAdmissao(params.token, d))) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
