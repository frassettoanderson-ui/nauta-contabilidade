import type { Categoria, Tag, Post, PostWithRelations, PaginatedPosts } from '@/types/blog'

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Erro na requisição')
  return res.json()
}

// ─── PUBLIC ────────────────────────────────────────────────────────────────

export function getPosts(opts: { page?: number; categoria?: string; busca?: string } = {}): Promise<PaginatedPosts> {
  const sp = new URLSearchParams()
  if (opts.page) sp.set('page', String(opts.page))
  if (opts.categoria) sp.set('categoria', opts.categoria)
  if (opts.busca) sp.set('busca', opts.busca)
  return fetch(`/api/blog/posts?${sp.toString()}`).then(r => json<PaginatedPosts>(r))
}

export function getCategorias(): Promise<Categoria[]> {
  return fetch('/api/blog/categorias').then(r => json<Categoria[]>(r))
}

export function getTags(): Promise<Tag[]> {
  return fetch('/api/blog/tags').then(r => json<Tag[]>(r))
}

// ─── ADMIN: POSTS ────────────────────────────────────────────────────────────

export function adminGetPosts(status?: 'rascunho' | 'publicado'): Promise<PostWithRelations[]> {
  const sp = new URLSearchParams({ admin: '1' })
  if (status) sp.set('status', status)
  return fetch(`/api/blog/posts?${sp.toString()}`).then(r => json<PostWithRelations[]>(r))
}

export function adminGetPost(id: string): Promise<PostWithRelations> {
  return fetch(`/api/blog/posts/${id}`).then(r => json<PostWithRelations>(r))
}

export function adminSavePost(data: Partial<Post> & { tagIds?: string[] }): Promise<Post> {
  return fetch('/api/blog/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).then(r => json<Post>(r))
}

export function adminDeletePost(id: string): Promise<void> {
  return fetch(`/api/blog/posts/${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

export function adminToggleStatus(id: string, currentStatus: 'rascunho' | 'publicado'): Promise<void> {
  const status = currentStatus === 'publicado' ? 'rascunho' : 'publicado'
  return fetch(`/api/blog/posts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  }).then(r => json(r)).then(() => undefined)
}

// ─── ADMIN: CATEGORIAS ─────────────────────────────────────────────────────

export function adminSaveCategoria(data: Partial<Categoria>): Promise<Categoria> {
  return fetch('/api/blog/categorias', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).then(r => json<Categoria>(r))
}

export function adminDeleteCategoria(id: string): Promise<void> {
  return fetch(`/api/blog/categorias/${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

// ─── ADMIN: TAGS ───────────────────────────────────────────────────────────

export function adminSaveTag(data: Partial<Tag>): Promise<Tag> {
  return fetch('/api/blog/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).then(r => json<Tag>(r))
}

export function adminDeleteTag(id: string): Promise<void> {
  return fetch(`/api/blog/tags/${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

// ─── LEADS ─────────────────────────────────────────────────────────────────

export async function saveLead(lead: { nome: string; whatsapp: string; email: string; interesse: string; mensagem?: string }) {
  const res = await fetch('/api/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...lead, origem: 'Site' }),
  })
  return json(res)
}

export interface LeadRow {
  id: string
  nome: string
  whatsapp: string
  email: string
  interesse: string
  etapa: string
  classificacao: number
  criado_em: string
  lembretes_pendentes?: number | string
  cliente_id?: string | null
  cadastro_completo?: boolean
  valor_honorario?: number | string | null
  valor_abertura?: number | string | null
  honorario_vencimento?: string | null
  negociacao_obs?: string | null
  responsavel_id?: string | null
  responsavel_nome?: string | null
  origem?: string | null
  indicado_por?: string | null
  contrato_status?: string | null
  contrato_autentique_status?: string | null
}

export interface UsuarioRow { id: string; username: string; role: string }
export function listUsuarios(): Promise<UsuarioRow[]> {
  return fetch('/api/sistema/usuarios').then(r => json<UsuarioRow[]>(r))
}

export interface ContratoRow {
  id: string; lead_id: string; tipo: number; status: string
  pdf_url: string | null; assinado_url: string | null; criado_em: string
  autentique_id?: string | null; autentique_status?: string | null; autentique_url?: string | null
  link_assinatura?: string | null
}
export function getContratoByLead(leadId: string): Promise<ContratoRow | null> {
  return fetch(`/api/contratos?lead=${leadId}`).then(r => json<ContratoRow | null>(r))
}
export function gerarContrato(leadId: string): Promise<ContratoRow> {
  return fetch('/api/contratos/gerar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId }),
  }).then(r => json<ContratoRow>(r))
}
export function enviarParaAssinatura(leadId: string): Promise<{ ok: boolean; autentique_id?: string }> {
  return fetch('/api/contratos/assinar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId }),
  }).then(r => json(r))
}
export function duplicarLead(leadId: string): Promise<{ ok: boolean; id: string }> {
  return fetch(`/api/leads/${leadId}/duplicar`, { method: 'POST' }).then(r => json(r))
}
export function cancelarAssinatura(leadId: string): Promise<{ ok: boolean }> {
  return fetch('/api/contratos/cancelar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId }),
  }).then(r => json(r))
}

export interface AtividadeRow {
  id: string
  lead_id: string
  descricao: string
  autor: string | null
  criado_em: string
}

export interface LembreteRow {
  id: string
  lead_id: string
  descricao: string
  data: string
  hora: string | null
  concluido: boolean
  criado_em: string
}

export interface LeadDetail extends LeadRow {
  atividades: AtividadeRow[]
  lembretes: LembreteRow[]
}

export function getLeads(): Promise<LeadRow[]> {
  return fetch('/api/leads').then(r => json<LeadRow[]>(r))
}

export function getLeadDetail(id: string): Promise<LeadDetail> {
  return fetch(`/api/leads/${id}`).then(r => json<LeadDetail>(r))
}

export function createLead(data: Partial<LeadRow>): Promise<LeadRow> {
  return fetch('/api/leads', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }).then(r => json<LeadRow>(r))
}

export function updateLead(id: string, fields: Partial<LeadRow>): Promise<void> {
  return fetch(`/api/leads/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
  }).then(r => json(r)).then(() => undefined)
}

export function deleteLead(id: string): Promise<void> {
  return fetch(`/api/leads/${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

export function addAtividade(leadId: string, descricao: string): Promise<AtividadeRow> {
  return fetch(`/api/leads/${leadId}/atividades`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ descricao }),
  }).then(r => json<AtividadeRow>(r))
}

export function addLembrete(leadId: string, descricao: string, data: string, hora?: string): Promise<LembreteRow> {
  return fetch(`/api/leads/${leadId}/lembretes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ descricao, data, hora }),
  }).then(r => json<LembreteRow>(r))
}

export function toggleLembrete(leadId: string, lembreteId: string, concluido: boolean): Promise<void> {
  return fetch(`/api/leads/${leadId}/lembretes`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lembreteId, concluido }),
  }).then(r => json(r)).then(() => undefined)
}

export function deleteLembrete(leadId: string, lembreteId: string): Promise<void> {
  return fetch(`/api/leads/${leadId}/lembretes?lembreteId=${lembreteId}`, { method: 'DELETE' })
    .then(r => json(r)).then(() => undefined)
}

export interface PendingLembrete {
  id: string; lead_id: string; descricao: string; data: string; hora: string | null; lead_nome: string
}
export function getPendingLembretes(): Promise<PendingLembrete[]> {
  return fetch('/api/sistema/lembretes').then(r => json<PendingLembrete[]>(r))
}

// ─── CLIENTES (cadastro completo) ───────────────────────────────────────────

export function uploadDoc(file: File): Promise<{ url: string; nome: string }> {
  const fd = new FormData(); fd.append('file', file)
  return fetch('/api/sistema/upload', { method: 'POST', body: fd }).then(r => json<{ url: string; nome: string }>(r))
}

export interface ArquivoRow { id: string; nome: string; url: string; restrito?: boolean; criado_em: string }
export function listArquivos(clienteId: string): Promise<ArquivoRow[]> {
  return fetch(`/api/clientes/${clienteId}/arquivos`).then(r => json<ArquivoRow[]>(r))
}
export function addArquivoCliente(clienteId: string, nome: string, url: string): Promise<ArquivoRow> {
  return fetch(`/api/clientes/${clienteId}/arquivos`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome, url }),
  }).then(r => json<ArquivoRow>(r))
}
export function deleteArquivoCliente(clienteId: string, arqId: string): Promise<void> {
  return fetch(`/api/clientes/${clienteId}/arquivos?arq=${arqId}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

export function saveCliente(payload: Record<string, unknown>): Promise<{ id: string }> {
  return fetch('/api/clientes', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }).then(r => json<{ id: string }>(r))
}

export function getClienteByLead(leadId: string): Promise<Record<string, unknown> | null> {
  return fetch(`/api/clientes?lead=${leadId}`).then(r => json<Record<string, unknown> | null>(r))
}

export function getCliente(id: string): Promise<Record<string, unknown>> {
  return fetch(`/api/clientes/${id}`).then(r => json<Record<string, unknown>>(r))
}

export function listClientes(): Promise<Record<string, unknown>[]> {
  return fetch('/api/clientes').then(r => json<Record<string, unknown>[]>(r))
}
export function atualizarEmpresaCliente(id: string, fields: Record<string, unknown>): Promise<{ atualizado: boolean; campos?: number }> {
  return fetch(`/api/clientes/${id}/atualizar-empresa`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
  }).then(r => json<{ atualizado: boolean; campos?: number }>(r))
}
export function setSituacaoCliente(id: string, situacao: string): Promise<{ ok: boolean }> {
  return fetch(`/api/clientes/${id}/situacao`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ situacao }),
  }).then(r => json(r))
}

export function deleteCliente(id: string): Promise<void> {
  return fetch(`/api/clientes/${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

export type LinkCadastroLead = { contratada: 'nauta' | 'atuan'; url: string | null; expira?: string | null }
// Link do cadastro para o cliente preencher, a partir do lead (cria a ficha se ainda não existe)
export function infoLinkCadastroLead(leadId: string): Promise<LinkCadastroLead> {
  return fetch(`/api/leads/${leadId}/link-cadastro`).then(r => json<LinkCadastroLead>(r))
}
export function gerarLinkCadastroLead(leadId: string): Promise<LinkCadastroLead> {
  return fetch(`/api/leads/${leadId}/link-cadastro`, { method: 'POST' }).then(r => json<LinkCadastroLead>(r))
}

export function gerarLinkCadastro(id: string): Promise<{ token: string; url: string }> {
  return fetch(`/api/clientes/${id}/link`, { method: 'POST' }).then(r => json<{ token: string; url: string }>(r))
}

// Abre (criando/vinculando se preciso) a ficha do cliente no Obrigô a partir do lead.
export function abrirFichaObrigo(leadId: string): Promise<{ empresaId: string; path: string }> {
  return fetch(`/api/onboarding/abrir-ficha`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId }),
  }).then(r => json<{ empresaId: string; path: string }>(r))
}

// Envia o cliente do Onboarding para o Kanban do Societário (card na coluna "Formulário").
export function enviarParaSocietario(leadId: string, servico: string, observacao: string): Promise<{ ok: true; codigo?: string; jaExistia: boolean }> {
  return fetch(`/api/onboarding/enviar-societario`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, servico, observacao }),
  }).then(r => json<{ ok: true; codigo?: string; jaExistia: boolean }>(r))
}

// ─── USUÁRIOS ────────────────────────────────────────────────────────────────

export function createUsuario(username: string, password: string, role: string): Promise<void> {
  return fetch('/api/sistema/usuarios', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password, role }),
  }).then(r => json(r)).then(() => undefined)
}

export interface UsuarioFull {
  id: string; username: string; role: string
  must_change_password?: boolean; menu_perms?: string[] | null; criado_em?: string
}
export function listUsuariosFull(): Promise<UsuarioFull[]> {
  return fetch('/api/sistema/usuarios').then(r => json<UsuarioFull[]>(r))
}
export function updateUsuario(id: string, data: { role?: string; menu_perms?: string[] | null }): Promise<void> {
  return fetch(`/api/sistema/usuarios/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }).then(r => json(r)).then(() => undefined)
}
export function deleteUsuario(id: string): Promise<void> {
  return fetch(`/api/sistema/usuarios/${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}
export function resetSenhaUsuario(id: string): Promise<void> {
  return fetch(`/api/sistema/usuarios/${id}/reset-password`, { method: 'POST' }).then(r => json(r)).then(() => undefined)
}

export function getOnboardingStatus(): Promise<{ temNovos: boolean; total?: number }> {
  return fetch('/api/onboarding/status').then(r => json(r))
}
export function getComercialStatus(): Promise<{ temNovos: boolean; total?: number }> {
  return fetch('/api/comercial/status').then(r => json(r))
}

export interface OnboardingCliente {
  id: string; nome: string; whatsapp: string; email: string; interesse: string
  valor_honorario: number | string | null
  onboarding_categoria: string | null; cliente_id: string | null
  honorario_vencimento?: string | null // 'YYYY-MM-DD'
  emp_nome?: string | null
  emp_cnpj?: string | null
  emp_data_abertura?: string | null // 'YYYY-MM-DD' — início de atividade na Receita
  cadastro_completo: boolean; checks: string[]
}
export function getOnboardingBoard(): Promise<OnboardingCliente[]> {
  return fetch('/api/onboarding/board').then(r => json<OnboardingCliente[]>(r))
}
export function setOnboardingCheck(leadId: string, itemKey: string, done: boolean): Promise<void> {
  return fetch('/api/onboarding/check', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, itemKey, done }),
  }).then(r => json(r)).then(() => undefined)
}
export function concluirOnboarding(leadId: string, valor?: number | null, vencimento?: string | null): Promise<void> {
  return fetch('/api/onboarding/concluir', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, valor, vencimento }),
  }).then(r => json(r)).then(() => undefined)
}
export function listFinanceiro(competencia?: string): Promise<Record<string, unknown>[]> {
  const q = competencia ? `?competencia=${encodeURIComponent(competencia)}` : ''
  return fetch(`/api/financeiro/clientes${q}`).then(r => json<Record<string, unknown>[]>(r))
}

// Categorias de serviço avulso
export interface CategoriaServico { id: string; nome: string }
export function listCategoriasServico(): Promise<CategoriaServico[]> {
  return fetch('/api/financeiro/categorias').then(r => json<CategoriaServico[]>(r))
}
export function addCategoriaServico(nome: string): Promise<CategoriaServico> {
  return fetch('/api/financeiro/categorias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome }) }).then(r => json(r))
}
export function deleteCategoriaServico(id: string): Promise<void> {
  return fetch(`/api/financeiro/categorias?id=${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

// Lançamentos
export interface Lancamento { id: string; tipo: string; categoria: string | null; descricao: string | null; cliente_nome: string | null; valor: number | string | null; data: string | null; autor: string | null; criado_em: string }
export function listLancamentos(tipo: 'entrada' | 'despesa'): Promise<Lancamento[]> {
  return fetch(`/api/financeiro/lancamentos?tipo=${tipo}`).then(r => json<Lancamento[]>(r))
}
export function addLancamento(l: { tipo: 'entrada' | 'despesa'; categoria?: string; descricao?: string; cliente_nome?: string; valor: number; data?: string }): Promise<Lancamento> {
  return fetch('/api/financeiro/lancamentos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(l) }).then(r => json(r))
}
export function deleteLancamento(id: string): Promise<void> {
  return fetch(`/api/financeiro/lancamentos?id=${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

// Despesas fixas
export interface DespesaFixa { id: string; descricao: string; categoria: string | null; valor: number | string | null; dia_vencimento: number | null; ativo: boolean }
export function listDespesasFixas(): Promise<DespesaFixa[]> {
  return fetch('/api/financeiro/despesas-fixas').then(r => json<DespesaFixa[]>(r))
}
export function addDespesaFixa(d: { descricao: string; categoria?: string; valor?: number; dia_vencimento?: number }): Promise<DespesaFixa> {
  return fetch('/api/financeiro/despesas-fixas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }).then(r => json(r))
}
export function toggleDespesaFixa(id: string, ativo: boolean): Promise<void> {
  return fetch('/api/financeiro/despesas-fixas', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ativo }) }).then(r => json(r)).then(() => undefined)
}
export function deleteDespesaFixa(id: string): Promise<void> {
  return fetch(`/api/financeiro/despesas-fixas?id=${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

export interface DashboardData {
  meses: string[]
  resultadoMes: number; recebidoSerie: number[]
  aReceberMes: number; aReceberSerie: number[]
  vencidosCount: number; vencidosSerie: number[]
  mesAtualIdx: number; cnpjsAtivos: number; cnpjsPerdidosMes: number; clientesPerdidosMes: number
  labels: { anterior: string; atual: string; seguinte: string }
  clientesNovos: {
    anterior: number; atual: number; projecao: number
    projecaoMaiorQueAnterior: boolean
    diasUteisDecorridos: number; diasUteisTotais: number
  }
  faturamento: { mesAtual: number; projecaoMesAtual: number; mesAnterior: number; projecaoMesSeguinte: number }
  faturamentoNovosClientes: number
  metaClientes: number
  primeiroHonorario: { anterior: number; atualEsperado: number; atualRealizado: number; seguinte: number }
  recorrencia: { anteriorRealizado: number; atualEsperado: number; atualRealizado: number; seguinteEsperado: number }
}
export function getDashboard(): Promise<DashboardData> {
  return fetch('/api/dashboard').then(r => json<DashboardData>(r))
}

// ─── METAS (Comercial → Cadastrar meta) ──────────────────────────────────────
export interface MetaData { competencia: string; metaClientes: number }
export function getMeta(competencia?: string): Promise<MetaData> {
  const q = competencia ? `?competencia=${encodeURIComponent(competencia)}` : ''
  return fetch(`/api/metas${q}`).then(r => json<MetaData>(r))
}
export function getMetasAno(ano: number): Promise<{ ano: number; metas: number[] }> {
  return fetch(`/api/metas?ano=${ano}`).then(r => json(r))
}
export function setMetasAno(ano: number, metas: number[]): Promise<{ ok: true }> {
  return fetch('/api/metas', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ano, metas }),
  }).then(r => json(r))
}
export function setMeta(competencia: string, metaClientes: number): Promise<{ ok: true }> {
  return fetch('/api/metas', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ competencia, metaClientes }),
  }).then(r => json(r))
}

// ─── CHAT INTERNO ────────────────────────────────────────────────────────────

export interface ChatContato { id: string; username: string; nome_completo: string | null; role: string; foto_url: string | null; online: boolean }
export interface ChatConversa {
  id: string; tipo: string; setor: string | null; visitante_nome: string | null; atualizado_em: string
  outro_id: string | null; outro_nome: string | null; outro_role: string | null; outro_foto: string | null; outro_online: boolean
  ultima_msg: string | null; ultima_arq: string | null; nao_lidas: number | string
}
export interface ChatMensagem { id: string; autor_id: string | null; autor_tipo: string; autor_nome: string | null; texto: string | null; arquivo_url: string | null; arquivo_nome: string | null; criado_em: string }

export function chatContatos(): Promise<ChatContato[]> {
  return fetch('/api/chat/contatos').then(r => json<ChatContato[]>(r))
}
export function chatConversas(): Promise<ChatConversa[]> {
  return fetch('/api/chat/conversas').then(r => json<ChatConversa[]>(r))
}
export interface ChatConversaSite { id: string; setor: string | null; visitante_nome: string | null; visitante_contato: string | null; atualizado_em: string; ultima_msg: string | null; nao_lidas: number | string }
export function chatSite(): Promise<ChatConversaSite[]> {
  return fetch('/api/chat/site').then(r => json<ChatConversaSite[]>(r))
}
export function chatAbrirDM(outroId: string): Promise<{ conversaId: string }> {
  return fetch('/api/chat/conversas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outroId }) }).then(r => json(r))
}
export function chatMensagens(conversaId: string): Promise<ChatMensagem[]> {
  return fetch(`/api/chat/${conversaId}/mensagens`).then(r => json<ChatMensagem[]>(r))
}
export function chatEnviar(conversaId: string, texto: string, arquivo_url?: string | null, arquivo_nome?: string | null): Promise<ChatMensagem> {
  return fetch(`/api/chat/${conversaId}/mensagens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto, arquivo_url, arquivo_nome }) }).then(r => json(r))
}
export function chatMarcarLido(conversaId: string): Promise<void> {
  return fetch(`/api/chat/${conversaId}/lido`, { method: 'POST' }).then(r => json(r)).then(() => undefined)
}
export function chatEncerrar(conversaId: string): Promise<void> {
  return fetch(`/api/chat/${conversaId}/encerrar`, { method: 'POST' }).then(r => json(r)).then(() => undefined)
}
export function chatNudge(conversaId: string): Promise<void> {
  return fetch(`/api/chat/${conversaId}/nudge`, { method: 'POST' }).then(r => json(r)).then(() => undefined)
}
export interface ChatHistorico { id: string; setor: string | null; visitante_nome: string | null; visitante_contato: string | null; criado_em: string; encerrada_em: string; encerrada_motivo: string | null }
export function chatHistorico(): Promise<ChatHistorico[]> {
  return fetch('/api/chat/historico').then(r => json<ChatHistorico[]>(r))
}

export interface PagamentoRow { id: string; competencia: string; valor: number | string | null; pago_em: string | null; criado_em: string; dispensado?: boolean }
export function listPagamentos(leadId: string): Promise<PagamentoRow[]> {
  return fetch(`/api/financeiro/${leadId}/pagamentos`).then(r => json<PagamentoRow[]>(r))
}
// A baixa manual também quita a cobrança no Asaas; se o Asaas recusar, avisa (a baixa local fica feita).
export function addPagamento(leadId: string, competencia: string, valor: number | null, pago_em: string | null): Promise<PagamentoRow> {
  return fetch(`/api/financeiro/${leadId}/pagamentos`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ competencia, valor, pago_em }),
  }).then(r => json<PagamentoRow & { asaas?: { asaasPaymentId: string; ok: boolean; erro?: string }[] }>(r)).then(p => {
    const falhas = (p.asaas ?? []).filter(a => !a.ok)
    if (falhas.length && typeof window !== 'undefined') {
      window.alert('Baixa registrada no sistema, mas o Asaas não confirmou o recebimento — ele pode continuar cobrando:\n' + falhas.map(f => `• ${f.asaasPaymentId}: ${f.erro}`).join('\n'))
    }
    return p
  })
}
export function deletePagamento(leadId: string, id: string): Promise<void> {
  return fetch(`/api/financeiro/${leadId}/pagamentos?id=${id}`, { method: 'DELETE' }).then(r => json(r)).then(() => undefined)
}

export interface EventoRow { id: string; tipo: string; descricao: string; prazo_pagamento: string | null; autor: string | null; criado_em: string }
export function listEventos(leadId: string): Promise<EventoRow[]> {
  return fetch(`/api/financeiro/${leadId}/eventos`).then(r => json<EventoRow[]>(r))
}
export function addEvento(leadId: string, tipo: string, descricao: string, prazo_pagamento: string | null): Promise<EventoRow> {
  return fetch(`/api/financeiro/${leadId}/eventos`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo, descricao, prazo_pagamento }),
  }).then(r => json<EventoRow>(r))
}

export interface OnboardingLead {
  id: string; nome: string; whatsapp: string; email: string
  interesse: string; classificacao: number; onboarding_etapa: number; criado_em: string
}
export function getOnboardingLeads(categoria: string): Promise<OnboardingLead[]> {
  return fetch(`/api/onboarding/leads?categoria=${encodeURIComponent(categoria)}`).then(r => json<OnboardingLead[]>(r))
}
export function iniciarOnboarding(leadId: string, categoria?: string): Promise<{ ok: boolean; categoria?: string }> {
  return fetch('/api/onboarding/iniciar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, categoria }),
  }).then(r => json(r))
}
export function marcarAssinaturaManual(leadId: string, file: File): Promise<{ ok: boolean; contratoId?: string }> {
  const fd = new FormData()
  fd.append('leadId', leadId)
  fd.append('file', file)
  return fetch('/api/contratos/assinatura-manual', { method: 'POST', body: fd }).then(r => json(r))
}

// ─── PERFIL ──────────────────────────────────────────────────────────────────

export interface PerfilRow {
  id: string; username: string; email: string | null; role: string
  nome_completo: string | null; telefone: string | null; foto_url: string | null
}
export function getPerfil(): Promise<PerfilRow | null> {
  return fetch('/api/sistema/perfil').then(r => json<PerfilRow | null>(r))
}
export function updatePerfil(data: { nome_completo?: string; telefone?: string; email?: string; foto_url?: string | null }): Promise<void> {
  return fetch('/api/sistema/perfil', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }).then(r => json(r)).then(() => undefined)
}

// ─── UPLOAD ────────────────────────────────────────────────────────────────

export async function uploadImage(file: File): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/api/blog/upload', { method: 'POST', body: fd })
  const data = await json<{ url: string }>(res)
  return data.url
}

// ─── COMISSÕES (Comercial) ───────────────────────────────────────────────────
export type { ComissoesData, ComissaoItem, ComissaoTotais, ComissaoEsperadoItem } from './comissoes'
export function getComissoes(ano: number, mes: number): Promise<import('./comissoes').ComissoesData> {
  return fetch(`/api/comercial/comissoes?ano=${ano}&mes=${mes}`).then(r => json(r))
}

// ─── ASAAS (cobrança automática) ─────────────────────────────────────────────
export interface AsaasResumoItem { status: string; vencimento: string; invoice_url: string | null; bank_slip_url: string | null; valor: number }
export interface AsaasResumo { configurado: boolean; ambiente: 'sandbox' | 'production'; resumo: Record<string, AsaasResumoItem> }
export interface AsaasCobrancaRow {
  id: string; asaas_payment_id: string; competencia: string; valor: number | string; vencimento: string
  status: string; billing_type: string; invoice_url: string | null; bank_slip_url: string | null; pago_em: string | null
}
export function asaasResumo(): Promise<AsaasResumo> {
  return fetch('/api/financeiro/asaas').then(r => json(r))
}
export function asaasCobrancas(leadId: string): Promise<AsaasCobrancaRow[]> {
  return fetch(`/api/financeiro/asaas?leadId=${encodeURIComponent(leadId)}`).then(r => json(r))
}
export function asaasSincronizar(leadId: string): Promise<{ ok: boolean; cobrancas?: number; cancelado?: boolean }> {
  return fetch('/api/financeiro/asaas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId }) }).then(r => json(r))
}
export interface CobrancaAtraso {
  leadId: string; competencia: string; reaproveitada: boolean; asaas_payment_id: string; invoice_url: string | null
  valor: number; vencimento: string; honorario?: number; multa?: number; juros?: number; dias?: number
}
/** Gera (ou reaproveita) o link Asaas do honorário atrasado mais antigo — multa 2% + juros 1% a.m. */
export function asaasGerarAtraso(leadId: string): Promise<CobrancaAtraso> {
  return fetch('/api/financeiro/asaas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, atraso: true }) }).then(r => json(r))
}
/** Atualiza (multa + juros do dia, vence em 3 dias) ou gera o boleto do atraso e já envia ao cliente */
export function asaasEnviarLink(leadId: string, semEncargos = false): Promise<{ link: CobrancaAtraso & { atualizada?: boolean }; envio: { envios: { canal: string; ok: boolean; erro?: string }[] } }> {
  return fetch('/api/financeiro/asaas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, enviarLink: true, semEncargos }) }).then(r => json(r))
}
export function asaasSincronizarTodos(): Promise<{ resultados: { leadId: string; nome: string; ok: boolean; erro?: string }[] }> {
  return fetch('/api/financeiro/asaas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ todos: true }) }).then(r => json(r))
}
export function asaasCancelar(leadId: string): Promise<{ ok: boolean }> {
  return fetch('/api/financeiro/asaas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, cancelar: true }) }).then(r => json(r))
}

// ─── RÉGUA DE COBRANÇA (WhatsApp da Nauta / e-mail) + PIX AUTOMÁTICO ────────
export type TipoEnvioCobranca = 'lembrete' | 'vencimento' | 'atraso'
export interface EnvioRow { id: string; tipo: string; canal: string; destino: string | null; mensagem: string; ok: boolean; erro: string | null; criado_em: string }
export interface EnviosResumo {
  whats: boolean; email: boolean
  envios: Record<string, { tipo: string; canal: string; ok: boolean; data: string }>
  pixAuto: Record<string, string> // leadId → CREATED | ACTIVE | CANCELLED | EXPIRED | REFUSED
  cobradosHoje?: string[] // leads que já receberam a cobrança manual hoje (1 por dia)
  lembradosHoje?: string[] // leads que já receberam o lembrete do boleto do mês hoje (1 por dia)
  // último lembrete de cada lead: quando e como saiu em cada canal (true = enviado, false = falhou, null = não tentou)
  lembretes?: Record<string, { quando: string; whats: boolean | null; email: boolean | null; retido?: string | null }>
  cobrancaEmMassa?: { total: number; feitos: number; inicio: string } | null
}
export interface PixAutoRow { id: string; asaas_auth_id: string; status: string; start_date: string | null; valor: number; payload: string | null; encoded_image: string | null; expira_em: string | null }
const postEnvios = (body: Record<string, unknown>) =>
  fetch('/api/financeiro/envios', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
export function enviosResumo(): Promise<EnviosResumo> { return fetch('/api/financeiro/envios').then(r => json(r)) }
export function listEnviosCobranca(leadId: string): Promise<EnvioRow[]> { return fetch(`/api/financeiro/envios?leadId=${encodeURIComponent(leadId)}`).then(r => json(r)) }
export function enviarCobrancaAgora(leadId: string, tipo: TipoEnvioCobranca): Promise<{ envios: { canal: string; ok: boolean; erro?: string }[] }> {
  return postEnvios({ leadId, tipo }).then(r => json(r))
}
// Cobrança manual: 1 dos 5 modelos (sem link), no máximo 1 por cliente por dia
export function cobrarComModelo(leadId: string, modelo: number): Promise<{ envios: { canal: string; ok: boolean; erro?: string }[] }> {
  return postEnvios({ leadId, modeloCobranca: modelo }).then(r => json(r))
}
export function cobrarTodosComModelo(modelo: number, leadIds?: string[]): Promise<{ iniciado: boolean; total: number }> {
  return postEnvios({ cobrarTodos: true, modelo, ...(leadIds ? { leadIds } : {}) }).then(r => json(r))
}
// Aba "Vencem em <mês>": lembrete com PIX e boleto do mês (1 por cliente por dia)
export function lembrarBoleto(leadId: string, cobrancaId?: string): Promise<{ envios: { canal: string; ok: boolean; erro?: string }[] }> {
  return postEnvios({ leadId, lembrete: true, cobrancaId }).then(r => json(r))
}
export function lembrarTodosBoletos(): Promise<{ iniciado: boolean; total: number }> {
  return postEnvios({ lembrarTodos: true }).then(r => json(r))
}
export function gerarPixAutomatico(leadId: string): Promise<PixAutoRow> { return postEnvios({ leadId, pixAuto: true }).then(r => json(r)) }
export function getPixAutomatico(leadId: string): Promise<PixAutoRow | null> { return fetch(`/api/financeiro/envios?leadId=${encodeURIComponent(leadId)}&pixAuto=1`).then(r => json(r)) }
export function cancelarPixAutomatico(leadId: string): Promise<{ ok: boolean }> { return postEnvios({ leadId, cancelarPixAuto: true }).then(r => json(r)) }
// 28/11/2026: cartão de crédito recorrente (assinatura Asaas em CREDIT_CARD)
export interface CartaoRecorrenteRow { ativo: boolean; assinatura: string | null; link: string | null; vencimento: string | null; valor: number | null; envio?: { envios: { canal: string; ok: boolean; erro?: string }[] } | null }
export function getCartaoRecorrente(leadId: string): Promise<CartaoRecorrenteRow> { return fetch(`/api/financeiro/envios?leadId=${encodeURIComponent(leadId)}&cartao=1`).then(r => json(r)) }
export function setCartaoRecorrente(leadId: string, ativar: boolean, enviarLink = false): Promise<CartaoRecorrenteRow> { return postEnvios({ leadId, cartaoRecorrente: ativar, enviarLink }).then(r => json(r)) }
export interface LoteCartaoRow { inicio: string; ativar: boolean; total: number; feitos: number; fim?: string; itens: { leadId: string; empresa: string; ok: boolean; msg: string }[] }
export function iniciarLoteCartao(leadIds: string[], ativar: boolean, enviarLink = true): Promise<LoteCartaoRow> { return postEnvios({ cartaoLote: leadIds, ativar, enviarLink }).then(r => json(r)) }
export function getLoteCartao(): Promise<LoteCartaoRow | null> { return fetch('/api/financeiro/envios?cartaoLote=1').then(r => json(r)) }

// ─── CONTAS A PAGAR ──────────────────────────────────────────────────────────
export interface ContaPagarRow {
  id: string; descricao: string; fornecedor: string | null; categoria: string | null
  valor: number; vencimento: string | null; pago: boolean; pago_em: string | null
  observacao: string | null; lancamento_id: string | null
}
export function listContasPagar(): Promise<ContaPagarRow[]> {
  return fetch('/api/financeiro/contas').then(r => json<ContaPagarRow[]>(r))
}
function postConta(body: Record<string, unknown>) {
  return fetch('/api/financeiro/contas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => json(r))
}
export function addContaPagar(c: { descricao: string; fornecedor?: string; categoria?: string; valor: number; vencimento?: string | null; observacao?: string }): Promise<ContaPagarRow> {
  return postConta({ action: 'add', ...c }) as Promise<ContaPagarRow>
}
export function pagarContaPagar(id: string, pagoEm: string): Promise<{ ok: boolean }> { return postConta({ action: 'pagar', id, pagoEm }) as Promise<{ ok: boolean }> }
export function desmarcarContaPagar(id: string): Promise<{ ok: boolean }> { return postConta({ action: 'desmarcar', id }) as Promise<{ ok: boolean }> }
export function deleteContaPagar(id: string): Promise<{ ok: boolean }> { return postConta({ action: 'delete', id }) as Promise<{ ok: boolean }> }

// ─── SUGESTÕES DE ALTERAÇÃO DO SISTEMA ─────────────────────────────────────
export type StatusSugestao = 'pendente' | 'concluida' | 'nao_aprovada'
export interface Sugestao {
  id: string; titulo: string; area: string | null; descricao: string; status: StatusSugestao
  autor_id: string | null; autor_nome: string | null; resposta: string | null
  resolvido_por: string | null; resolvido_em: string | null; criado_em: string
}
export function listSugestoes(): Promise<Sugestao[]> { return fetch('/api/sugestoes').then(r => json(r)) }
export function addSugestao(d: { titulo: string; area?: string; descricao: string }): Promise<Sugestao> {
  return fetch('/api/sugestoes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }).then(r => json(r))
}
export function resolverSugestao(id: string, status: StatusSugestao, resposta?: string): Promise<Sugestao> {
  return fetch('/api/sugestoes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status, resposta }) }).then(r => json(r))
}
export function deleteSugestao(id: string): Promise<{ ok: boolean }> {
  return fetch(`/api/sugestoes?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).then(r => json(r))
}
