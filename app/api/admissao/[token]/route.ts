import { NextRequest, NextResponse } from 'next/server'
import { abrirAdmissao, papelDoLink, gravarParte, limparFuncionario, limparEmpregador } from '@/lib/admissao'
import { ADM_ETAPA1, ADM_ETAPA2, ADM_FILHO } from '@/lib/admissao-campos'

export const dynamic = 'force-dynamic'

// Público (sem login) — Ficha Admissional (03/12/2026). Dois links da mesma ficha: o do funcionário (token) e o do
// empregador (dados._tok_emp). Cada um envia a sua parte, em qualquer ordem; com as duas, a ficha fica concluída.
// Sem Autentique (usuário: "só não vamos assinar pelo Autentique; amanhã vemos outra forma") — o funcionário confirma
// com a declaração (data, hora e IP ficam registrados).
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const r = await abrirAdmissao(params.token)
  if (!r) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  return NextResponse.json(r)
}

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 })
  const link = await papelDoLink(params.token)
  if (!link) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  if (link.concluida) return NextResponse.json({ error: 'Esta ficha já foi concluída.' }, { status: 409 })
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || ''

  let parte: Record<string, unknown>
  const falta: string[] = []
  // 04/12/2026: link único — o link do funcionário (o que vai na mensagem) traz a ficha inteira (empregador + empregado)
  const unica = link.papel === 'funcionario'
  if (unica) {
    parte = { ...limparEmpregador(body), ...limparFuncionario(body) }
    ADM_ETAPA2.filter(c => c.obrig && !parte[c.k]).forEach(c => falta.push(c.label))
    ADM_ETAPA1.filter(c => c.obrig && !parte[c.k]).forEach(c => falta.push(c.label))
    if (!parte.adm_filhos_menores) falta.push('Filhos menores (sim/não)')
    if (parte.adm_filhos_menores === 'Sim') {
      const fs = parte.adm_filhos as Record<string, string>[]
      if (!fs.length) falta.push('Dados dos filhos menores')
      fs.forEach((f, i) => ADM_FILHO.filter(c => c.obrig && !f[c.k]).forEach(c => falta.push(`${c.label} (filho ${i + 1})`)))
    }
    if (!parte.adm_declaracao) falta.push('a declaração no fim da ficha')
  } else {
    parte = limparEmpregador(body)
    ADM_ETAPA2.filter(c => c.obrig && !parte[c.k]).forEach(c => falta.push(c.label))
  }
  if (falta.length) return NextResponse.json({ error: 'Preencha: ' + falta.join(', ') }, { status: 400 })
  const r = await gravarParte(params.token, parte, ip, unica)
  if (!r) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  return NextResponse.json({ ok: true, papel: r.papel, concluida: r.concluida })
}
