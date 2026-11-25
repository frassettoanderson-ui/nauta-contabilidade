import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import pool from '@/lib/db'
import { sincronizarUsuariosObrigoSemFalhar } from '@/lib/obrigo-usuarios'

export const dynamic = 'force-dynamic'

const ROLES = ['admin', 'gerente', 'comercial', 'fiscal', 'pessoal', 'atendente']

async function ensureGestor() {
  const session = await getServerSession(authOptions)
  const role = (session?.user as unknown as { role?: string })?.role
  if (!session || (role !== 'admin' && role !== 'gerente')) return null
  return session
}

// Atualiza cargo e permissões de menu
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!await ensureGestor()) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

  const body = await req.json()
  const { role, menu_perms, departamentos } = body
  if (role && !ROLES.includes(role)) return NextResponse.json({ error: 'Cargo inválido' }, { status: 400 })

  // 25/11/2026 (usuário): liberar/tirar escritórios (Nauta, Atuan, MEIs, Vértice) pela tela Consultar
  if (Array.isArray(body.escritorios) && !('role' in body) && !('menu_perms' in body) && !('departamentos' in body)) {
    const esc: string[] = body.escritorios.map(String)
    if (!esc.length) return NextResponse.json({ error: 'Deixe pelo menos um escritório liberado.' }, { status: 400 })
    await pool.query(`DELETE FROM usuario_empresas ue USING empresas e WHERE ue.empresa_id = e.id AND ue.admin_user_id = $1 AND NOT (e.slug = ANY($2))`, [params.id, esc])
    await pool.query(`INSERT INTO usuario_empresas (admin_user_id, empresa_id) SELECT $1, e.id FROM empresas e WHERE e.slug = ANY($2) AND NOT EXISTS (SELECT 1 FROM usuario_empresas x WHERE x.admin_user_id = $1 AND x.empresa_id = e.id)`, [params.id, esc])
    const avisoObrigo = await sincronizarUsuariosObrigoSemFalhar()
    return NextResponse.json({ ok: true, avisoObrigo })
  }
  // 24/11/2026: só os departamentos (tela Consultar) — não mexe em cargo/menu
  if (!('role' in body) && !('menu_perms' in body) && Array.isArray(departamentos)) {
    await pool.query(`UPDATE admin_users SET departamentos = $1 WHERE id = $2`, [departamentos.map(String), params.id])
    const avisoObrigo = await sincronizarUsuariosObrigoSemFalhar()
    return NextResponse.json({ ok: true, avisoObrigo })
  }

  // menu_perms: null = usa padrão do cargo; array = personalizado
  const perms: string[] | null = Array.isArray(menu_perms) ? menu_perms : null

  await pool.query(
    `UPDATE admin_users SET role = COALESCE($1, role), menu_perms = $2, departamentos = COALESCE($4, departamentos) WHERE id = $3`,
    [role ?? null, perms, params.id, Array.isArray(departamentos) ? departamentos.map(String) : null]
  )
  const avisoObrigo = await sincronizarUsuariosObrigoSemFalhar()
  return NextResponse.json({ ok: true, avisoObrigo })
}

// Exclui usuário
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await ensureGestor()
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

  // Não deixa excluir a si mesmo
  const selfId = (session.user as unknown as { id?: string })?.id
  if (selfId === params.id) return NextResponse.json({ error: 'Você não pode excluir o próprio usuário.' }, { status: 400 })

  await pool.query(`DELETE FROM admin_users WHERE id = $1`, [params.id])
  const avisoObrigo = await sincronizarUsuariosObrigoSemFalhar() // some do ERP → fica inativo no Obrigô
  return NextResponse.json({ ok: true, avisoObrigo })
}
