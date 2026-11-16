import { randomBytes } from 'crypto'
import pool from './db'

// Links avulsos de cadastro: a pessoa preenche a mesma ficha do cliente novo e os dados ficam
// só aqui (Relatórios › Links de cadastro).
// 12/11/2026 (usuário: "link de cadastro avulso, sem passar pelo comercial... quando o cliente preencher, já cria o
// quadro no onboarding"): link com onboarding = true cria lead (Fechado) + cliente e põe no Onboarding ao preencher.

export interface CadastroLink {
  id: string
  token: string
  destinatario: string
  observacao: string | null
  criado_por: string | null
  criado_em: string
  aberto_em: string | null
  preenchido_em: string | null
  atualizado_em: string | null
  dados?: Record<string, unknown> | null
  senha_gov?: string | null
  onboarding?: boolean
  necessidade?: string | null
  lead_id?: string | null
}

// Senha gov.br dos sócios fica dentro de dados.socios — só sai para a coordenação
function semSenhasSocios(d: Record<string, unknown> | null) {
  if (!d || !Array.isArray(d.socios)) return d
  return { ...d, socios: (d.socios as Record<string, unknown>[]).map(s => { const c = { ...s }; delete c.senha_gov; return c }) }
}

const COLS = `id, token, destinatario, observacao, criado_por, criado_em, aberto_em, preenchido_em, atualizado_em, onboarding, necessidade, lead_id`

export async function listarLinks(empresaId: string | null): Promise<CadastroLink[]> {
  const r = await pool.query(
    `SELECT ${COLS}, dados->>'emp_nome' AS emp_nome, dados->>'cli_nome_completo' AS cli_nome
       FROM cadastro_links WHERE ($1::uuid IS NULL OR empresa_id = $1) ORDER BY criado_em DESC`, [empresaId])
  return r.rows
}

export async function criarLink(empresaId: string | null, destinatario: string, observacao: string | null, criadoPor: string | null,
  onboarding = false, necessidade: string | null = null) {
  const token = randomBytes(12).toString('base64url')
  const r = await pool.query(
    `INSERT INTO cadastro_links (empresa_id, token, destinatario, observacao, criado_por, onboarding, necessidade)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
    [empresaId, token, destinatario, observacao, criadoPor, onboarding, necessidade])
  return r.rows[0] as CadastroLink
}

export async function obterLink(id: string, empresaId: string | null, comSenha: boolean) {
  const r = await pool.query(
    `SELECT ${COLS}, dados${comSenha ? ', senha_gov' : ''} FROM cadastro_links WHERE id = $1 AND ($2::uuid IS NULL OR empresa_id = $2)`, [id, empresaId])
  const l = (r.rows[0] ?? null) as CadastroLink | null
  if (l && !comSenha) l.dados = semSenhasSocios(l.dados ?? null)
  return l
}

export async function excluirLink(id: string, empresaId: string | null) {
  await pool.query(`DELETE FROM cadastro_links WHERE id = $1 AND ($2::uuid IS NULL OR empresa_id = $2)`, [id, empresaId])
}

// Público (pelo token): marca a 1ª abertura e devolve o que já foi preenchido (sem a senha gov.br)
export async function abrirPorToken(token: string) {
  const r = await pool.query(
    `UPDATE cadastro_links SET aberto_em = COALESCE(aberto_em, now()) WHERE token = $1 RETURNING dados, necessidade`, [token])
  if (!r.rows[0]) return null
  const d = (semSenhasSocios(r.rows[0].dados) ?? {}) as Record<string, unknown>
  // necessidade (1ª pergunta do formulário): a escolhida ao gerar o link, senão a que o cliente marcou
  return { ...d, necessidade: r.rows[0].necessidade ?? d.necessidade ?? null }
}

export async function salvarPorToken(token: string, dados: Record<string, unknown>, senhaGov: string) {
  // Sócio que reenviar com a senha gov.br em branco mantém a que já estava salva
  const ant = (await pool.query(`SELECT dados FROM cadastro_links WHERE token = $1`, [token])).rows[0]?.dados as Record<string, unknown> | null
  if (Array.isArray(dados.socios) && Array.isArray(ant?.socios)) {
    const antigos = ant!.socios as Record<string, unknown>[]
    dados.socios = (dados.socios as Record<string, unknown>[]).map((s, i) => (s && !s.senha_gov && antigos[i]?.senha_gov) ? { ...s, senha_gov: antigos[i].senha_gov } : s)
  }
  const r = await pool.query(
    `UPDATE cadastro_links
        SET dados = $2, senha_gov = COALESCE(NULLIF($3, ''), senha_gov),
            preenchido_em = COALESCE(preenchido_em, now()), atualizado_em = now()
      WHERE token = $1 RETURNING id, onboarding`, [token, JSON.stringify(dados), senhaGov])
  if (!r.rows[0]) return false
  if (r.rows[0].onboarding) {
    try { await criarNoOnboarding(r.rows[0].id) }
    catch (e) { console.error('[cadastro-links] onboarding falhou', r.rows[0].id, e) }
  }
  return true
}

// 16/11/2026: dados da OAB (sociedade unipessoal de advocacia) — não há colunas no cadastro; vão como anotação do lead
export function textoOab(o: unknown): string | null {
  if (!o || typeof o !== 'object') return null
  const x = o as Record<string, string>
  if (!x.numero && !x.emDia && !x.associado) return null
  const data = x.data ? ` (inscrito em ${String(x.data).split('-').reverse().join('/')})` : ''
  return `Dados da OAB (link de cadastro): inscrição nº ${x.numero || '—'}/${x.seccional || '—'}${data} · Em dia com a anuidade e obrigações da OAB: ${x.emDia || '—'} · Associado a escritório de contabilidade: ${x.associado || '—'}${x.associado === 'Sim' && x.qual ? ` (${x.qual})` : ''}`
}

// Link com onboarding: 1º envio cria lead (Fechado, origem "Link avulso") + cliente e põe no Onboarding;
// reenvio só atualiza o cadastro do cliente já criado.
async function criarNoOnboarding(linkId: string) {
  const { saveCliente, getClienteByLead, addArquivo } = await import('./clientes')
  const { insertLead, iniciarOnboarding, addAtividade } = await import('./leads')
  const { categoriaFromInteresse } = await import('./onboarding')
  const l = (await pool.query(`SELECT * FROM cadastro_links WHERE id = $1`, [linkId])).rows[0]
  if (!l) return
  const d = { ...((l.dados ?? {}) as Record<string, unknown>) }
  const txt = (v: unknown) => String(v ?? '').trim()
  const necessidade = txt(l.necessidade) || txt(d.necessidade) || 'Trocar de contador' // a escolhida pela equipe vale mais
  const cnhs = Array.isArray(d.cli_cnh_arquivos) ? (d.cli_cnh_arquivos as unknown[]).map(String) : []
  // 16/11/2026: link de MEI também manda o comprovante de endereço
  const comps = Array.isArray(d.cli_comprovante_arquivos) ? (d.cli_comprovante_arquivos as unknown[]).map(String) : []
  const oabTxt = textoOab(d.oab_info)
  delete d.necessidade; delete d.cli_cnh_arquivos; delete d.cli_comprovante_arquivos; delete d.oab_info
  const payload: Record<string, unknown> = { ...d }
  if (l.senha_gov) payload.cli_senha_gov = l.senha_gov

  let leadId = l.lead_id as string | null
  if (leadId && !(await pool.query(`SELECT 1 FROM leads WHERE id = $1`, [leadId])).rows[0]) leadId = null
  if (leadId) {
    const cli = await getClienteByLead(leadId) as { id: string } | null
    await saveCliente({ ...payload, id: cli?.id, lead_id: leadId, socios: (d.socios as Record<string, unknown>[]) ?? [] }, cli ? undefined : (l.empresa_id ?? undefined))
    await addAtividade(leadId, 'Cliente atualizou o cadastro pelo link avulso', 'Cliente (link)').catch(() => {})
    if (oabTxt) await addAtividade(leadId, oabTxt, 'Cliente (link)').catch(() => {})
    return
  }
  const lead = await insertLead({
    nome: txt(d.cli_nome_completo) || txt(d.emp_proprietario_nome) || txt(d.emp_nome) || txt(l.destinatario),
    whatsapp: txt(d.emp_telefone), email: txt(d.cli_email) || txt(d.emp_email),
    interesse: necessidade, etapa: 'fechado', origem: 'Link avulso (presencial)', empresa_id: l.empresa_id ?? null,
    responsavel_nome: l.criado_por ?? null,
  })
  leadId = lead.id as string
  await pool.query(`UPDATE cadastro_links SET lead_id = $2 WHERE id = $1`, [linkId, leadId])
  const clienteId = await saveCliente({ ...payload, lead_id: leadId, socios: (d.socios as Record<string, unknown>[]) ?? [] }, lead.empresa_id ?? undefined) as string
  const doc = necessidade === 'Abrir MEI' ? 'Documento com foto' : 'CNH'
  for (const [i, url] of cnhs.entries()) await addArquivo(clienteId, `${doc} ${i + 1} (link avulso)`, url).catch(() => {})
  for (const [i, url] of comps.entries()) await addArquivo(clienteId, `Comprovante de endereço ${i + 1} (link avulso)`, url).catch(() => {})
  if (oabTxt) await addAtividade(leadId, oabTxt, 'Cliente (link)').catch(() => {})
  await addAtividade(leadId, `Cadastro feito pelo link avulso (${txt(l.destinatario)}) — sem passar pelo comercial`, 'Cliente (link)').catch(() => {})
  await iniciarOnboarding(leadId, categoriaFromInteresse(necessidade) ?? 'trocar-de-contador')
}
