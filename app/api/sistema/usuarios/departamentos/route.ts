import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { departamentosObrigo, sincronizarUsuariosObrigo } from '@/lib/obrigo-usuarios'

export const dynamic = 'force-dynamic'

async function gestor() {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  return !!session && (role === 'admin' || role === 'gerente')
}

// 24/11/2026: departamentos do Obrigô (Acessórias) — opções do cadastro de usuários
export async function GET() {
  if (!await gestor()) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  return NextResponse.json(await departamentosObrigo())
}

// Forçar a sincronização (botão "Sincronizar com Acessórias")
export async function POST() {
  if (!await gestor()) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  try { return NextResponse.json({ ok: true, ...(await sincronizarUsuariosObrigo()) }) }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }) }
}
