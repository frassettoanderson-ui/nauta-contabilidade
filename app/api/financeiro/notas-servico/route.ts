import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { empresaAtiva } from '@/lib/tenant'
import { EMITENTES, PADRAO, motorConfigurado, listar, tomadores, validar, criar, emitir, lerNota } from '@/lib/nfse-motor'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// 11/12/2026: Financeiro › Notas Fiscais (NFS-e pelo motor fiscal). O emitente é o perfil ativo (Atuan × Nauta).
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const emp = await empresaAtiva()
  if (!emp) return NextResponse.json({ error: 'Sem empresa ativa' }, { status: 400 })
  const emitente = EMITENTES[emp.slug] ?? null
  const [notas, clientes] = emitente ? await Promise.all([listar(emp.id), tomadores(emp.id)]) : [[], []]
  return NextResponse.json({ perfil: emp.nome, emitente, padrao: PADRAO, motor: motorConfigurado(), notas, clientes })
}


// POST { tomador..., valor, descricao, codigo, nbs?, competencia? } → emite na hora
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const emp = await empresaAtiva()
  const emitente = emp ? EMITENTES[emp.slug] : null
  if (!emp || !emitente) return NextResponse.json({ error: 'Este perfil não emite nota por aqui (só Atuan e Nauta).' }, { status: 400 })
  if (!motorConfigurado()) return NextResponse.json({ error: 'O emissor fiscal não está configurado neste servidor.' }, { status: 503 })
  const n = lerNota(await req.json().catch(() => ({})))
  const erro = validar(n)
  if (erro) return NextResponse.json({ error: erro }, { status: 400 })
  const quem = session.user?.name ?? session.user?.email ?? ''
  const id = await criar(emp.id, emitente.cnpj, n, quem)
  return NextResponse.json(await emitir(id))
}
