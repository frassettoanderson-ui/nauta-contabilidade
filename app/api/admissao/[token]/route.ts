import { NextRequest, NextResponse } from 'next/server'
import { abrirAdmissao, lerDados, gravarDados, limparEtapa1, limparEtapa2 } from '@/lib/admissao'
import { enviarParaAssinatura } from '@/lib/admissao-assinatura'
import { ADM_ETAPA1, ADM_ETAPA2, ADM_FILHO } from '@/lib/admissao-campos'

export const dynamic = 'force-dynamic'

// Público (sem login) — Ficha Admissional pelo link mandado no WhatsApp (03/12/2026).
// 2 etapas no mesmo link: POST { etapa: 'funcionario', ... } e depois POST { etapa: 'empregador', ... } (conclui e vai para
// a assinatura na Autentique com código por SMS).
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const r = await abrirAdmissao(params.token)
  if (!r) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  return NextResponse.json(r)
}

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 })
  const atual = await lerDados(params.token)
  if (!atual) return NextResponse.json({ error: 'Link inválido' }, { status: 404 })
  const ass = atual.dados._assinatura as { link?: string } | undefined
  if (atual.preenchido && ass?.link) return NextResponse.json({ error: 'Esta ficha já foi concluída.', assinar: ass.link }, { status: 409 })

  if (body.etapa === 'funcionario') {
    const d = limparEtapa1(body)
    const falta = ADM_ETAPA1.filter(c => c.obrig && !d[c.k]).map(c => c.label)
    if (!d.adm_filhos_menores) falta.push('Filhos menores (sim/não)')
    if (d.adm_filhos_menores === 'Sim') {
      const fs = d.adm_filhos as Record<string, string>[]
      if (!fs.length) falta.push('Dados dos filhos menores')
      fs.forEach((f, i) => ADM_FILHO.filter(c => c.obrig && !f[c.k]).forEach(c => falta.push(`${c.label} (filho ${i + 1})`)))
    }
    if (falta.length) return NextResponse.json({ error: 'Preencha: ' + falta.join(', ') }, { status: 400 })
    await gravarDados(params.token, { ...atual.dados, ...d, etapa: 'funcionario', funcionario_em: new Date().toISOString() }, false)
    return NextResponse.json({ ok: true })
  }

  if (body.etapa === 'empregador') {
    if (atual.dados.etapa !== 'funcionario') return NextResponse.json({ error: 'O funcionário ainda não preencheu a parte dele.' }, { status: 400 })
    const d = limparEtapa2(body)
    const falta = ADM_ETAPA2.filter(c => c.obrig && !d[c.k]).map(c => c.label)
    const cel = String(d.adm_resp_celular ?? '').replace(/\D/g, '')
    if (d.adm_resp_celular && (cel.length < 10 || cel.length > 13)) falta.push('Celular válido com DDD')
    if (falta.length) return NextResponse.json({ error: 'Preencha: ' + falta.join(', ') }, { status: 400 })
    const dados = { ...atual.dados, ...d, empregador_em: new Date().toISOString() }
    await gravarDados(params.token, dados, true)
    try {
      const a = await enviarParaAssinatura(dados)
      await gravarDados(params.token, { ...dados, _assinatura: a }, true)
      return NextResponse.json({ ok: true, assinar: a.link })
    } catch (e) {
      console.error('[admissao] Autentique', e)
      return NextResponse.json({ ok: true, assinar: null, aviso: 'Ficha salva. A assinatura não pôde ser gerada agora — a Nauta vai enviar o link de assinatura.' })
    }
  }
  return NextResponse.json({ error: 'Etapa inválida' }, { status: 400 })
}
