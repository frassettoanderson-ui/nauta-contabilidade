import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { empresaAtivaId } from '@/lib/tenant'
import { validar, emitir, marcarParaTentar, atualizar, excluirRejeitada, cancelar, registrarCancelada, obter, lerNota, cancelarAsaas } from '@/lib/nfse-motor'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// POST { acao: 'tentar' (com os dados corrigidos) | 'cancelar' | 'registrar_cancelada' }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const empresaId = await empresaAtivaId()
  if (!empresaId) return NextResponse.json({ error: 'Sem empresa ativa' }, { status: 400 })
  const quem = session.user?.name ?? session.user?.email ?? ''
  const b = await req.json().catch(() => ({}))
  // Nota automática do Asaas (id "asaas:<id>"): só cancelar, pelo próprio Asaas
  if (params.id.startsWith('asaas:')) {
    if (b.acao !== 'cancelar') return NextResponse.json({ error: 'Nota do Asaas: só dá para cancelar por aqui.' }, { status: 400 })
    try { return NextResponse.json(await cancelarAsaas(params.id.slice(6), empresaId)) }
    catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 422 }) }
  }
  if (b.acao === 'tentar') {
    if (b.dados) {
      const n = lerNota(b.dados)
      const erro = validar(n)
      if (erro) return NextResponse.json({ error: erro }, { status: 400 })
      await atualizar(params.id, empresaId, n)
    }
    if (!(await marcarParaTentar(params.id, empresaId))) return NextResponse.json({ error: 'Esta nota não pode ser emitida de novo (já autorizada ou em processamento).' }, { status: 409 })
    return NextResponse.json(await emitir(params.id))
  }
  const justificativa = String(b.justificativa ?? '').trim()
  if (b.acao === 'cancelar') {
    if (justificativa.length < 15) return NextResponse.json({ error: 'Escreva o motivo do cancelamento (mínimo 15 letras).' }, { status: 400 })
    const r = await cancelar(params.id, empresaId, justificativa, Number(b.codigoMotivo) || 1, quem)
    if (r.erro) return NextResponse.json({ error: r.erro }, { status: 422 })
    return NextResponse.json(await obter(params.id, empresaId))
  }
  if (b.acao === 'registrar_cancelada') {
    await registrarCancelada(params.id, empresaId, justificativa || 'sem motivo informado', quem)
    return NextResponse.json(await obter(params.id, empresaId))
  }
  return NextResponse.json({ error: 'ação desconhecida' }, { status: 400 })
}

// Só nota REJEITADA (nunca existiu na Receita) sai da lista
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const empresaId = await empresaAtivaId()
  if (!empresaId || !(await excluirRejeitada(params.id, empresaId))) return NextResponse.json({ error: 'Só nota rejeitada pode ser excluída.' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
