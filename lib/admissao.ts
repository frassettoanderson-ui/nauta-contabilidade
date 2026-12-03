import { randomBytes } from 'crypto'
import pool from './db'
import { NEC_ADMISSAO, ADM_TODOS, ADM_FILHO, MAX_FILHOS } from './admissao-campos'

// 03/12/2026 (usuário): Ficha admissional mandada pelo botão do painel do WhatsApp. Fica na tabela cadastro_links
// (necessidade = 'FICHA ADMISSIONAL', sem onboarding) — aparece em Relatórios › Links de cadastro com "Ver dados".
// O telefone e o número (bot) da conversa ficam na observação ("... | fone=55... | bot=NAUTA"): o robô do PC usa para
// avisar na própria conversa quando o cliente envia e o painel para achar a ficha do contato.
const NAUTA = 'b996666a-b63f-4d0b-a5d2-1fb75d7dbbe9'
const OBS = 'Ficha admissional (painel do WhatsApp)'

export async function criarAdmissao(destinatario: string, empresa: string | null, criadoPor: string | null, fone = '', bot = '') {
  const token = randomBytes(12).toString('base64url')
  const dados = empresa ? { adm_empresa: empresa } : {}
  const obs = OBS + (fone ? ` | fone=${fone.replace(/\D/g, '')}` : '') + (bot ? ` | bot=${bot.replace(/[^\w-]/g, '')}` : '')
  const r = await pool.query(
    `INSERT INTO cadastro_links (empresa_id, token, destinatario, observacao, criado_por, onboarding, necessidade, dados)
     VALUES ($1, $2, $3, $4, $5, false, $6, $7) RETURNING id, token`,
    [NAUTA, token, destinatario, obs, criadoPor, NEC_ADMISSAO, JSON.stringify(dados)])
  return r.rows[0] as { id: string; token: string }
}

export async function abrirAdmissao(token: string) {
  const r = await pool.query(
    `UPDATE cadastro_links SET aberto_em = COALESCE(aberto_em, now())
      WHERE token = $1 AND necessidade = $2 RETURNING dados, preenchido_em`, [token, NEC_ADMISSAO])
  if (!r.rows[0]) return null
  return { dados: (r.rows[0].dados ?? {}) as Record<string, unknown>, preenchido: !!r.rows[0].preenchido_em }
}

// ficha já preenchida (página de impressão) — só pelo token, sem marcar abertura
export async function fichaPorToken(token: string) {
  const r = await pool.query(
    `SELECT destinatario, dados, preenchido_em FROM cadastro_links WHERE token = $1 AND necessidade = $2`, [token, NEC_ADMISSAO])
  return (r.rows[0] ?? null) as { destinatario: string; dados: Record<string, unknown>; preenchido_em: string | null } | null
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

// fichas PREENCHIDAS — por telefone (últimos 8 dígitos) ou desde uma data (robô do PC)
export async function listarAdmissoes(fone: string, desde: string) {
  const f = fone.replace(/\D/g, '').slice(-8)
  const r = await pool.query(
    `SELECT id, token, destinatario, observacao, criado_por, criado_em, preenchido_em, atualizado_em, dados
       FROM cadastro_links
      WHERE necessidade = $1 AND preenchido_em IS NOT NULL
        AND ($2 = '' OR observacao ~ ('fone=\\d*' || $2))
        AND ($3 = '' OR atualizado_em >= $3::timestamptz)
      ORDER BY preenchido_em DESC LIMIT 500`, [NEC_ADMISSAO, f, desde])
  return r.rows.map(x => {
    const o = String(x.observacao ?? '')
    return { ...x, fone: (o.match(/fone=(\d+)/) ?? [])[1] ?? '', bot: (o.match(/bot=([\w-]+)/) ?? [])[1] ?? '' }
  })
}
