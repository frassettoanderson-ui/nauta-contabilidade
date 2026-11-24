import crypto from 'crypto'
import pool from '@/lib/db'

// 24/11/2026 (usuário): o menu "Acessórias" (Obrigô) não tem mais usuários e departamentos próprios.
// Quem manda é este cadastro (Usuários › Criar/Consultar). A cada mudança, a lista completa vai para o
// Obrigô da Nauta, que cria/atualiza/desativa os usuários e refaz os membros de cada departamento.
// Chamada servidor→servidor assinada com o mesmo segredo do SSO (HMAC de "ts.corpo").

const PERFIL = 'nauta' // só o Obrigô da Nauta (o da Atuan não é mexido)
const BASE = (process.env.GESTOROA_INTERNAL_URL || 'http://127.0.0.1:4002').replace(/\/$/, '')

export const DEPARTAMENTOS_PADRAO = ['Administrativo', 'Alvarás', 'Contábil', 'Fiscal', 'Pessoal', 'Societário']

// Mesma identidade usada no SSO (app/api/sso/gestoroa): e-mail, ou o login virando um e-mail interno
export function identidadeObrigo(u: { email?: string | null; username?: string | null }): string {
  if (u.email) return u.email.trim().toLowerCase()
  return `${String(u.username ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '.')}@usuarios.obrigo.interno`
}

async function chamar(body: object): Promise<Record<string, unknown>> {
  const secret = process.env.SSO_GESTOROA_SECRET
  if (!secret) throw new Error('SSO_GESTOROA_SECRET não configurado')
  const ts = Math.floor(Date.now() / 1000)
  const corpo = JSON.stringify(body)
  const assinatura = crypto.createHmac('sha256', secret).update(`${ts}.${corpo}`).digest('hex')
  const r = await fetch(`${BASE}/api/v1/auth/sso/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Ts': String(ts), 'X-Sync-Assinatura': assinatura },
    body: corpo,
    signal: AbortSignal.timeout(20000),
    cache: 'no-store',
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((j as { error?: { message?: string } })?.error?.message || `Obrigô respondeu ${r.status}`)
  return ((j as { data?: Record<string, unknown> }).data ?? j) as Record<string, unknown>
}

// Envia todos os usuários com acesso à Nauta para o Obrigô
export async function sincronizarUsuariosObrigo(): Promise<Record<string, unknown>> {
  const { rows } = await pool.query(`
    SELECT u.username, u.email, u.nome_completo, u.role, u.departamentos
      FROM admin_users u
     WHERE EXISTS (SELECT 1 FROM usuario_empresas ue JOIN empresas e ON e.id = ue.empresa_id
                    WHERE ue.admin_user_id = u.id AND e.slug = $1)
     ORDER BY u.username`, [PERFIL])
  if (!rows.length) throw new Error('Nenhum usuário com acesso à Nauta (nada enviado)')
  const usuarios = rows.map((u: { username: string; email: string | null; nome_completo: string | null; role: string | null; departamentos: string[] | null }) => ({
    email: identidadeObrigo(u),
    nome: (u.nome_completo || '').trim(), // sem nome completo: o Obrigô mantém o nome que já tem (o login não substitui)
    role: u.role || undefined,
    departamentos: u.departamentos ?? [],
  }))
  return chamar({ perfil: PERFIL, usuarios })
}

// Não deixa uma falha no Obrigô quebrar a tela de usuários: registra e segue
export async function sincronizarUsuariosObrigoSemFalhar(): Promise<string | null> {
  try { await sincronizarUsuariosObrigo(); return null }
  catch (e) { console.error('[obrigo-sync]', (e as Error).message); return (e as Error).message }
}

// Departamentos existentes no Obrigô da Nauta (para as opções do cadastro)
export async function departamentosObrigo(): Promise<string[]> {
  try {
    const r = await chamar({ perfil: PERFIL })
    const d = r.departamentos
    return Array.isArray(d) && d.length ? (d as string[]) : DEPARTAMENTOS_PADRAO
  } catch {
    return DEPARTAMENTOS_PADRAO
  }
}
