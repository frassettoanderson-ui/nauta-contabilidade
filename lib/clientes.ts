import pool from './db'
import { emitCrmChange } from './realtime'
import { syncEmpresaFromNauta } from './obrigo-sync'
import { asaasConfigurado, sincronizarLead, cancelarAssinatura } from './asaas'

const CLI_COLS = [
  'cli_nome_completo', 'cli_rg', 'cli_cpf', 'cli_nascimento', 'cli_nome_pai', 'cli_nome_mae',
  'cli_estado_civil', 'cli_recibo_irpf', 'cli_titulo_eleitor', 'cli_email', 'cli_endereco', 'cli_bairro', 'cli_cidade_estado', 'cli_cep',
  'cli_doc_url', 'cli_cert_url', 'cli_cert_senha', 'cli_senha_gov',
  'emp_nome', 'emp_fantasia', 'emp_cnpj', 'emp_regime', 'emp_endereco', 'emp_bairro', 'emp_cidade_estado', 'emp_cep',
  'emp_inscricao_imobiliaria', 'emp_area_ocupada', 'emp_edificacao', 'emp_usa_glp',
  'emp_proprietario_nome', 'emp_proprietario_cpf', 'emp_atividade', 'emp_capital_social', 'emp_telefone', 'emp_email',
  'emp_tem_filiais', 'emp_filiais',
]

const SOCIO_COLS = [
  'nome_completo', 'rg', 'cpf', 'nascimento', 'nome_pai', 'nome_mae', 'participacao',
  'estado_civil', 'recibo_irpf', 'titulo_eleitor', 'doc_url', 'cert_url', 'cert_senha', 'senha_gov',
]

type AnyObj = Record<string, unknown>

export async function listClientes(empresaId: string) {
  const res = await pool.query(
    `SELECT
        c.id, c.lead_id, c.emp_nome, c.emp_cnpj, c.emp_cidade_estado, c.emp_regime, c.criado_em, c.situacao, c.inativado_em,
        COALESCE(NULLIF(c.emp_telefone, ''), l.whatsapp) AS emp_telefone,
        COALESCE(
          (SELECT s.nome_completo FROM cliente_socios s
            WHERE s.cliente_id = c.id ORDER BY s.ordem ASC LIMIT 1),
          NULLIF(c.cli_nome_completo, ''),
          l.nome
        ) AS responsavel,
        l.origem    AS lead_origem,
        l.interesse AS lead_interesse
     FROM clientes c
     LEFT JOIN leads l ON l.id = c.lead_id
     WHERE c.empresa_id = $1
       -- lead ainda no CRM (contrato), onboarding não iniciado: não aparece até iniciar
       AND (c.lead_id IS NULL OR COALESCE(l.em_onboarding, false) OR COALESCE(l.onboarding_concluido, false))
     ORDER BY c.criado_em DESC`,
    [empresaId]
  )
  return res.rows
}

export async function getClienteByLead(leadId: string, empresaId?: string) {
  const res = empresaId
    ? await pool.query(`SELECT id FROM clientes WHERE lead_id = $1 AND empresa_id = $2 LIMIT 1`, [leadId, empresaId])
    : await pool.query(`SELECT id FROM clientes WHERE lead_id = $1 LIMIT 1`, [leadId])
  if (!res.rows[0]) return null
  return getCliente(res.rows[0].id)
}

const SITUACOES = ['ativo', 'em_processo', 'inativo']
export async function setSituacaoCliente(id: string, situacao: string, empresaId?: string) {
  if (!SITUACOES.includes(situacao)) throw new Error('Situação inválida')
  // inativado_em marca o mês em que o cliente foi perdido (métrica "CNPJs perdidos" do painel)
  const sets = `situacao = $2, inativado_em = CASE WHEN $2 = 'inativo' THEN COALESCE(inativado_em, NOW()) ELSE NULL END`
  if (empresaId) {
    await pool.query(`UPDATE clientes SET ${sets} WHERE id = $1 AND empresa_id = $3`, [id, situacao, empresaId])
  } else {
    await pool.query(`UPDATE clientes SET ${sets} WHERE id = $1`, [id, situacao])
  }
  // Cliente inativo (contrato cancelado) sai do faturamento; reativado volta a ser cobrado.
  await pool.query(
    `UPDATE leads SET financeiro_ativo = $2 WHERE id = (SELECT lead_id FROM clientes WHERE id = $1)`,
    [id, situacao !== 'inativo']
  ).catch(() => {})
  // Asaas: contrato cancelado encerra a assinatura; reativado recria (sem bloquear a tela)
  if (asaasConfigurado()) {
    const lr = await pool.query(`SELECT lead_id FROM clientes WHERE id = $1`, [id]).catch(() => ({ rows: [] as { lead_id: string }[] }))
    const leadId = lr.rows[0]?.lead_id as string | undefined
    if (leadId) {
      const op = situacao === 'inativo' ? cancelarAssinatura(leadId) : sincronizarLead(leadId)
      op.catch(e => console.error('[asaas] situação cliente:', (e as Error).message))
    }
  }
  emitCrmChange()
  return { ok: true }
}

export async function getCliente(id: string) {
  const c = await pool.query(`SELECT * FROM clientes WHERE id = $1`, [id])
  if (!c.rows[0]) return null
  const s = await pool.query(`SELECT * FROM cliente_socios WHERE cliente_id = $1 ORDER BY ordem ASC`, [id])
  return { ...c.rows[0], socios: s.rows }
}

// Atualiza SOMENTE os dados da empresa (usado na atualizacao em lote pelo CNPJ/Receita).
// Nao toca em socios, arquivos, campos do cliente (cli_*) nem na situacao.
// So grava campos presentes e nao-vazios (nunca apaga um dado existente com valor vazio).
const EMP_ATUALIZAVEIS = [
  'emp_nome', 'emp_fantasia', 'emp_endereco', 'emp_bairro', 'emp_cep',
  'emp_cidade_estado', 'emp_telefone', 'emp_atividade', 'emp_cnpj',
]
export async function atualizarEmpresaCliente(id: string, empresaId: string | undefined, fields: AnyObj) {
  const cols = EMP_ATUALIZAVEIS.filter(k => fields[k] !== undefined && String(fields[k] ?? '').trim() !== '')
  if (cols.length === 0) return { atualizado: false }
  const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ')
  const vals = cols.map(c => fields[c])
  if (empresaId) {
    await pool.query(
      `UPDATE clientes SET ${sets}, atualizado_em = NOW() WHERE id = $1 AND empresa_id = $${cols.length + 2}`,
      [id, ...vals, empresaId],
    )
  } else {
    await pool.query(`UPDATE clientes SET ${sets}, atualizado_em = NOW() WHERE id = $1`, [id, ...vals])
  }
  return { atualizado: true, campos: cols.length }
}

// Converte string vazia/undefined em null (evita erro em colunas numéricas/boolean)
const norm = (v: unknown) => (v === '' || v === undefined ? null : v)

// Pares de campos que representam o MESMO dado (pessoa ↔ empresa). Preenchemos o
// slot vazio com o par já preenchido, para o dado aparecer prefillado em qualquer
// etapa (popup de contrato, link de cadastro do onboarding, etc.).
const PARES_UNIFICADOS: [string, string][] = [
  ['cli_nome_completo', 'emp_proprietario_nome'],
  ['cli_email', 'emp_email'],
  ['cli_endereco', 'emp_endereco'],
  ['cli_bairro', 'emp_bairro'],
  ['cli_cep', 'emp_cep'],
  ['cli_cidade_estado', 'emp_cidade_estado'],
]

export async function saveCliente(payload: AnyObj & { id?: string; lead_id?: string; socios?: AnyObj[] }, empresaId?: string) {
  // emp_filiais é JSONB — serializa se vier como array/objeto
  if (payload.emp_filiais != null && typeof payload.emp_filiais !== 'string') {
    payload.emp_filiais = JSON.stringify(payload.emp_filiais)
  }
  // Puxa o contato do lead (fonte única) para preencher os campos de contato que
  // estiverem vazios no cliente — o popup do contrato, por ex., não coleta telefone.
  const leadIdContato = (payload.lead_id as string)
    || (payload.id ? (await pool.query(`SELECT lead_id FROM clientes WHERE id = $1`, [payload.id])).rows[0]?.lead_id : null)
  if (leadIdContato) {
    const lr = await pool.query(`SELECT nome, whatsapp, email FROM leads WHERE id = $1`, [leadIdContato])
    const lead = lr.rows[0]
    if (lead) {
      const fill = (k: string, v: unknown) => { if (v && !String(payload[k] ?? '').trim()) payload[k] = v }
      fill('emp_telefone', lead.whatsapp)
      fill('emp_email', lead.email); fill('cli_email', lead.email)
      fill('cli_nome_completo', lead.nome); fill('emp_proprietario_nome', lead.nome)
    }
  }

  for (const [a, b] of PARES_UNIFICADOS) {
    const va = String(payload[a] ?? '').trim()
    const vb = String(payload[b] ?? '').trim()
    if (va && !vb) payload[b] = payload[a]
    else if (vb && !va) payload[a] = payload[b]
  }
  // Limpa rótulo "E-mail:" colado por engano e espaços nos campos de e-mail
  // (a Autentique recusa qualquer coisa fora do formato ao enviar o contrato).
  for (const k of ['cli_email', 'emp_email']) {
    if (payload[k]) payload[k] = String(payload[k]).replace(/^\s*e-?mail\s*:?\s*/i, '').trim()
  }
  const cliData = CLI_COLS.map(c => norm(payload[c]))
  let clienteId = payload.id as string | undefined

  if (clienteId) {
    const sets = CLI_COLS.map((c, i) => `${c} = $${i + 2}`).join(', ')
    if (empresaId) {
      // guard por empresa: não atualiza cliente de outro escritório
      await pool.query(
        `UPDATE clientes SET ${sets}, atualizado_em = NOW() WHERE id = $1 AND empresa_id = $${CLI_COLS.length + 2}`,
        [clienteId, ...cliData, empresaId]
      )
    } else {
      await pool.query(`UPDATE clientes SET ${sets}, atualizado_em = NOW() WHERE id = $1`, [clienteId, ...cliData])
    }
  } else {
    const cols = ['lead_id', 'empresa_id', ...CLI_COLS]
    const ph = cols.map((_, i) => `$${i + 1}`).join(', ')
    const res = await pool.query(
      `INSERT INTO clientes (${cols.join(', ')}) VALUES (${ph}) RETURNING id`,
      [payload.lead_id ?? null, empresaId ?? null, ...cliData]
    )
    clienteId = res.rows[0].id
  }

  // Regrava sócios
  await pool.query(`DELETE FROM cliente_socios WHERE cliente_id = $1`, [clienteId])
  const socios = payload.socios ?? []
  for (let i = 0; i < socios.length; i++) {
    const s = socios[i]
    // pula sócio totalmente vazio
    if (!s.nome_completo && !s.cpf) continue
    const cols = ['cliente_id', 'ordem', ...SOCIO_COLS]
    const vals = [clienteId, i + 1, ...SOCIO_COLS.map(c => norm(s[c]))]
    const ph = cols.map((_, j) => `$${j + 1}`).join(', ')
    await pool.query(`INSERT INTO cliente_socios (${cols.join(', ')}) VALUES (${ph})`, vals)
  }

  // Unificação de contato: espelha os dados de contato do cadastro de volta no lead
  // (fonte única de contato). Só sobrescreve o lead quando o valor do cadastro existe.
  {
    const tel = String(payload.emp_telefone ?? '')
    const mail = String(payload.emp_email ?? payload.cli_email ?? '')
    const nome = String(payload.cli_nome_completo ?? payload.emp_proprietario_nome ?? '')
    await pool.query(
      `UPDATE leads SET
         whatsapp = COALESCE(NULLIF($2, ''), whatsapp),
         email    = COALESCE(NULLIF($3, ''), email),
         nome     = COALESCE(NULLIF($4, ''), nome)
       WHERE id = (SELECT lead_id FROM clientes WHERE id = $1)`,
      [clienteId, tel, mail, nome]
    )
  }

  emitCrmChange()
  // Sobe o cadastro para a Empresa do Obrigô (não bloqueia; fire-and-forget).
  void syncEmpresaFromNauta(clienteId as string)
  // 09/11/2026: cadastro completo de lead fechado → contrato da Atuan sai sozinho (contrato-auto.ts)
  void pool.query(`SELECT lead_id FROM clientes WHERE id = $1`, [clienteId])
    .then(r => r.rows[0]?.lead_id && import('./contrato-auto').then(m => m.gerarContratoAutomatico(r.rows[0].lead_id)))
    .catch(() => {})
  return clienteId
}

export async function deleteCliente(id: string) {
  await pool.query(`DELETE FROM clientes WHERE id = $1`, [id])
  emitCrmChange()
}

// ─── Arquivos do cliente (Drive) ────────────────────────────────────────────

export async function listArquivos(clienteId: string) {
  const res = await pool.query(
    `SELECT id, nome, url, restrito, criado_em FROM cliente_arquivos WHERE cliente_id = $1 ORDER BY criado_em DESC`,
    [clienteId]
  )
  return res.rows
}

export async function addArquivo(clienteId: string, nome: string, url: string) {
  const res = await pool.query(
    `INSERT INTO cliente_arquivos (cliente_id, nome, url) VALUES ($1, $2, $3) RETURNING id, nome, url, restrito, criado_em`,
    [clienteId, nome, url]
  )
  return res.rows[0]
}

// Arquivo restrito de texto (ex.: senha gov.br) — substitui o anterior de mesmo nome
export async function addArquivoTextoRestrito(clienteId: string, nome: string, conteudo: string) {
  await pool.query(`DELETE FROM cliente_arquivos WHERE cliente_id = $1 AND restrito = true AND nome = $2`, [clienteId, nome])
  await pool.query(
    `INSERT INTO cliente_arquivos (cliente_id, nome, url, restrito, conteudo) VALUES ($1, $2, '', true, $3)`,
    [clienteId, nome, conteudo]
  )
}

export async function getConteudoArquivo(arqId: string): Promise<{ nome: string; conteudo: string | null } | null> {
  const r = await pool.query(`SELECT nome, conteudo FROM cliente_arquivos WHERE id = $1`, [arqId])
  return r.rows[0] ?? null
}

export async function deleteArquivo(id: string) {
  await pool.query(`DELETE FROM cliente_arquivos WHERE id = $1`, [id])
}

export async function generateLinkToken(id: string): Promise<string> {
  const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
  // Link válido por 7 dias
  await pool.query(`UPDATE clientes SET link_token = $1, link_token_expira = NOW() + INTERVAL '7 days' WHERE id = $2`, [token, id])
  return token
}

export async function getClienteByToken(token: string) {
  const res = await pool.query(
    `SELECT id FROM clientes WHERE link_token = $1 AND (link_token_expira IS NULL OR link_token_expira > NOW()) LIMIT 1`,
    [token]
  )
  if (!res.rows[0]) return null
  return getCliente(res.rows[0].id)
}
