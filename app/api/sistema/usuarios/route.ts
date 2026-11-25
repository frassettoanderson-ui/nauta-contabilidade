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
  const res = await pool.query(`SELECT u.id, u.username, u.role, u.must_change_password, u.menu_perms, u.departamentos, u.criado_em, COALESCE((SELECT array_agg(e.slug ORDER BY e.slug) FROM usuario_empresas ue JOIN empresas e ON e.id = ue.empresa_id WHERE ue.admin_user_id = u.id), '{}') AS escritorios FROM admin_users u ORDER BY u.criado_em DESC`)
  return NextResponse.json(res.rows)
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  if (!session || (role !== 'admin' && role !== 'gerente')) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }
  const { username, password, role: novoRole, departamentos, escritorios } = await req.json()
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
  // 25/11/2026 (usuário): escritórios liberados (Nauta, Atuan, MEIs, Vértice) — sem nenhum, o sistema abria só a Atuan
  const esc: string[] = Array.isArray(escritorios) && escritorios.length ? escritorios.map(String) : ['nauta', 'atuan']
  await pool.query(`INSERT INTO usuario_empresas (admin_user_id, empresa_id) SELECT u.id, e.id FROM admin_users u, empresas e WHERE lower(u.username) = lower($1) AND e.slug = ANY($2) AND NOT EXISTS (SELECT 1 FROM usuario_empresas x WHERE x.admin_user_id = u.id AND x.empresa_id = e.id)`, [username.trim(), esc])
  // 24/11/2026: o Obrigô (Acessórias) usa este cadastro — manda a lista atualizada
  const avisoObrigo = await sincronizarUsuariosObrigoSemFalhar()
  return NextResponse.json({ ok: true, avisoObrigo })
}
