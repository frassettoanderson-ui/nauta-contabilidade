import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import bcrypt from 'bcryptjs'
import pool from '@/lib/db'
import { sincronizarUsuariosObrigoSemFalhar } from '@/lib/obrigo-usuarios'

export const dynamic = 'force-dynamic'

const ROLES = ['admin', 'gerente', 'comercial', 'fiscal', 'pessoal', 'atendente']

export async function GET() {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  if (!session || (role !== 'admin' && role !== 'gerente')) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }
  const res = await pool.query(`SELECT id, username, role, must_change_password, menu_perms, departamentos, criado_em FROM admin_users ORDER BY criado_em DESC`)
  return NextResponse.json(res.rows)
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  if (!session || (role !== 'admin' && role !== 'gerente')) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }
  const { username, password, role: novoRole, departamentos } = await req.json()
  const deps: string[] = Array.isArray(departamentos) ? departamentos.map(String) : []
  if (!username?.trim() || !password) return NextResponse.json({ error: 'Usuário e senha são obrigatórios' }, { status: 400 })
  if (!ROLES.includes(novoRole)) return NextResponse.json({ error: 'Cargo inválido' }, { status: 400 })

  const hash = await bcrypt.hash(password, 12)
  try {
    await pool.query(
      `INSERT INTO admin_users (username, password_hash, role, must_change_password, departamentos) VALUES ($1, $2, $3, true, $4)`,
      [username.trim(), hash, novoRole, deps]
    )
  } catch {
    return NextResponse.json({ error: 'Usuário já existe' }, { status: 409 })
  }
  // 24/11/2026: o Obrigô (Acessórias) usa este cadastro — manda a lista atualizada
  const avisoObrigo = await sincronizarUsuariosObrigoSemFalhar()
  return NextResponse.json({ ok: true, avisoObrigo })
}
