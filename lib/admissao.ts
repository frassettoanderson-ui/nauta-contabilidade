import { randomBytes } from 'crypto'
import pool from './db'
import { NEC_ADMISSAO, ADM_ETAPA1, ADM_ETAPA2, ADM_FILHO, MAX_FILHOS } from './admissao-campos'

// 03/12/2026 (usuário): Ficha admissional mandada pelo ícone do painel do WhatsApp. Fica na tabela cadastro_links
// (necessidade = 'FICHA ADMISSIONAL', sem onboarding) — aparece em Relatórios › Links de cadastro com "Ver dados".
// O telefone e o número (bot) da conversa ficam na observação ("... | fone=55... | bot=NAUTA"): o robô do PC usa para
// avisar na própria conversa quando a ficha fica completa e o painel para achar a ficha do contato.
// 03/12/2026 (2) (usuário: "ao clicar para enviar, sejam gerados dois links, um para o empregado e outro para o empregador;
// o do empregador não precisa assinar, o empregado precisa assinar o dele; quando ambos enviarem chega a notificação;
// sem Autentique"): DOIS links na mesma ficha — token (funcionário) e dados._tok_emp (empregador). Cada um preenche a sua
// parte em qualquer ordem (dados.func_em / dados.emp_em); com as duas, preenchido_em = ficha unificada pronta.
const NAUTA = 'b996666a-b63f-4d0b-a5d2-1fb75d7dbbe9'
const OBS = 'Ficha admissional (painel do WhatsApp)'
export type Papel = 'funcionario' | 'empregador'

export async function criarAdmissao(destinatario: string, empresa: string | null, criadoPor: string | null, fone = '', bot = '') {
  const token = randomBytes(12).toString('base64url')
  const tokEmp = randomBytes(12).toString('base64url')
  const dados: Record<string, unknown> = { _tok_emp: tokEmp }
  if (empresa) dados.adm_empresa = empresa
  const obs = OBS + (fone ? ` | fone=${fone.replace(/\D/g, '')}` : '') + (bot ? ` | bot=${bot.replace(/[^\w-]/g, '')}` : '')
  const r = await pool.query(
    `INSERT INTO cadastro_links (empresa_id, token, destinatario, observacao, criado_por, onboarding, necessidade, dados)
     VALUES ($1, $2, $3, $4, $5, false, $6, $7) RETURNING id, token`,
    [NAUTA, token, destinatario, obs, criadoPor, NEC_ADMISSAO, JSON.stringify(dados)])
  return { id: r.rows[0].id as string, token, tokEmp }
}

// acha a ficha pelo link do funcionário (token) OU do empregador (dados._tok_emp)
async function porLink(token: string) {
  const r = await pool.query(
    `SELECT id, token, dados, preenchido_em FROM cadastro_links
      WHERE necessidade = $2 AND (token = $1 OR dados->>'_tok_emp' = $1) LIMIT 1`, [token, NEC_ADMISSAO])
  const x = r.rows[0]
  if (!x) return null
  const dados = (x.dados ?? {}) as Record<string, unknown>
  return { id: x.id as string, papel: (x.token === token ? 'funcionario' : 'empregador') as Papel, dados, concluida: !!x.preenchido_em }
}

const semInternos = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith('_')))

export async function abrirAdmissao(token: string) {
  const f = await porLink(token)
  if (!f) return null
  await pool.query(`UPDATE cadastro_links SET aberto_em = COALESCE(aberto_em, now()) WHERE id = $1`, [f.id])
  return { papel: f.papel, dados: semInternos(f.dados), func_ok: !!f.dados.func_em, emp_ok: !!f.dados.emp_em, concluida: f.concluida }
}

// ficha (página de impressão) — pelo link do funcionário (o da lista)
export async function fichaPorToken(token: string) {
  const r = await pool.query(
    `SELECT id, destinatario, dados, preenchido_em FROM cadastro_links WHERE token = $1 AND necessidade = $2`, [token, NEC_ADMISSAO])
  return (r.rows[0] ?? null) as { id: string; destinatario: string; dados: Record<string, unknown>; preenchido_em: string | null } | null
}

const txt = (v: unknown) => String(v ?? '').trim().slice(0, 300)

// funcionário: dados pessoais, filhos, perguntas e a declaração (assinatura simples até definirem outra forma)
export function limparFuncionario(body: Record<string, unknown>) {
  const d: Record<string, unknown> = {}
  for (const c of ADM_ETAPA1) d[c.k] = txt(body[c.k])
  d.adm_filhos_menores = body.adm_filhos_menores === 'Sim' ? 'Sim' : body.adm_filhos_menores === 'Não' ? 'Não' : ''
  const filhos = Array.isArray(body.adm_filhos) ? (body.adm_filhos as Record<string, unknown>[]).slice(0, MAX_FILHOS) : []
  d.adm_filhos = d.adm_filhos_menores === 'Sim'
    ? filhos.map(f => Object.fromEntries(ADM_FILHO.map(c => [c.k, txt(f?.[c.k])]))).filter(f => f.nome)
    : []
  d.adm_declaracao = body.adm_declaracao === true
  return d
}

// empregador: empresa e reservado à empresa
export function limparEmpregador(body: Record<string, unknown>) {
  const d: Record<string, unknown> = {}
  for (const c of ADM_ETAPA2) d[c.k] = txt(body[c.k])
  return d
}

// grava a parte de um dos dois; quando as duas estão feitas, a ficha fica concluída (preenchido_em)
// 04/12/2026 (usuário: "vamos enviar só uma com a parte do empregado e do empregador"): ambas=true → link único,
// a ficha inteira vem de uma vez e já fica concluída.
export async function gravarParte(token: string, parte: Record<string, unknown>, ip: string, ambas = false) {
  const f = await porLink(token)
  if (!f) return null
  const agora = new Date().toISOString()
  const marca = ambas ? { func_em: agora, func_ip: ip, emp_em: agora, emp_ip: ip }
    : f.papel === 'funcionario' ? { func_em: agora, func_ip: ip } : { emp_em: agora, emp_ip: ip }
  const dados = { ...f.dados, ...parte, ...marca }
  const concluir = !!dados.func_em && !!dados.emp_em
  await pool.query(
    `UPDATE cadastro_links SET dados = $2, atualizado_em = now(),
            preenchido_em = CASE WHEN $3 THEN COALESCE(preenchido_em, now()) ELSE preenchido_em END
      WHERE id = $1`, [f.id, JSON.stringify(dados), concluir])
  return { papel: f.papel, concluida: concluir }
}

export async function papelDoLink(token: string) {
  const f = await porLink(token)
  return f ? { papel: f.papel, concluida: f.concluida, feito: f.papel === 'funcionario' ? !!f.dados.func_em : !!f.dados.emp_em } : null
}

// fichas CONCLUÍDAS (as duas partes) — por telefone (últimos 8 dígitos) ou desde uma data (robô do PC)
export async function listarAdmissoes(fone: string, desde: string) {
  const f = fone.replace(/\D/g, '').slice(-8)
  const r = await pool.query(
    `SELECT id, token, destinatario, observacao, criado_por, criado_em, preenchido_em, atualizado_em, dados - '_tok_emp' AS dados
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
