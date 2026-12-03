import { randomBytes } from 'crypto'
import pool from './db'
import { NEC_ADMISSAO, ADM_TODOS, ADM_FILHO, MAX_FILHOS } from './admissao-campos'

// 03/12/2026 (usuário): Ficha Admissional mandada pelo botão do painel do WhatsApp. Fica na tabela cadastro_links
// (necessidade = 'FICHA ADMISSIONAL', sem onboarding) — aparece em Relatórios › Links de cadastro com "Ver dados".
const NAUTA = 'b996666a-b63f-4d0b-a5d2-1fb75d7dbbe9'

export async function criarAdmissao(destinatario: string, empresa: string | null, criadoPor: string | null) {
  const token = randomBytes(12).toString('base64url')
  const dados = empresa ? { adm_empresa: empresa } : {}
  const r = await pool.query(
    `INSERT INTO cadastro_links (empresa_id, token, destinatario, observacao, criado_por, onboarding, necessidade, dados)
     VALUES ($1, $2, $3, $4, $5, false, $6, $7) RETURNING id, token`,
    [NAUTA, token, destinatario, 'Ficha admissional (painel do WhatsApp)', criadoPor, NEC_ADMISSAO, JSON.stringify(dados)])
  return r.rows[0] as { id: string; token: string }
}

export async function abrirAdmissao(token: string) {
  const r = await pool.query(
    `UPDATE cadastro_links SET aberto_em = COALESCE(aberto_em, now())
      WHERE token = $1 AND necessidade = $2 RETURNING dados, preenchido_em`, [token, NEC_ADMISSAO])
  if (!r.rows[0]) return null
  return { dados: (r.rows[0].dados ?? {}) as Record<string, unknown>, preenchido: !!r.rows[0].preenchido_em }
}

// só os campos da ficha (o resto do corpo é ignorado)
export function limparAdmissao(body: Record<string, unknown>) {
  const s = (v: unknown) => String(v ?? '').trim().slice(0, 300)
  const d: Record<string, unknown> = {}
  for (const c of ADM_TODOS) d[c.k] = s(body[c.k])
  d.adm_filhos_menores = body.adm_filhos_menores === 'Sim' ? 'Sim' : body.adm_filhos_menores === 'Não' ? 'Não' : ''
  const filhos = Array.isArray(body.adm_filhos) ? (body.adm_filhos as Record<string, unknown>[]).slice(0, MAX_FILHOS) : []
  d.adm_filhos = d.adm_filhos_menores === 'Sim'
    ? filhos.map(f => Object.fromEntries(ADM_FILHO.map(c => [c.k, s(f?.[c.k])]))).filter(f => f.nome)
    : []
  return d
}

export async function salvarAdmissao(token: string, dados: Record<string, unknown>) {
  const r = await pool.query(
    `UPDATE cadastro_links SET dados = $3, preenchido_em = COALESCE(preenchido_em, now()), atualizado_em = now()
      WHERE token = $1 AND necessidade = $2 RETURNING id`, [token, NEC_ADMISSAO, JSON.stringify(dados)])
  return !!r.rows[0]
}
