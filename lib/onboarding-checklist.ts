// Config do checklist de onboarding por setor/categoria — client-safe (sem pg).

export interface ChecklistItem { key: string; label: string }

export const SETORES = [
  { id: 'gerente',   label: 'Gerente' },
  { id: 'fiscal',    label: 'Fiscal' },
  { id: 'pessoal',   label: 'Pessoal' },
  { id: 'atendente', label: 'Atendente' },
] as const

export type SetorId = typeof SETORES[number]['id']

// Item automático: marca sozinho quando o cadastro do cliente está completo.
export const ITEM_CADASTRO = 'gerente:cadastro'

// Atividades comuns às categorias Abertura / Troca de contador / Deixar de ser MEI.
const BASE: Record<SetorId, ChecklistItem[]> = {
  gerente: [
    { key: ITEM_CADASTRO,         label: 'Preencher cadastro completo' },
    { key: 'gerente:pagamento',   label: 'Conferir pagamento' },
    { key: 'gerente:pendencias',  label: 'Verificar pendências fiscais, estaduais, municipais e trabalhistas' },
    { key: 'gerente:alinhamento', label: 'Reunião de alinhamento fiscal, contábil e trabalhista' },
  ],
  pessoal: [
    { key: 'pessoal:procuracao',    label: 'Procuração e-CAC PJ e CPF dos sócios' },
    { key: 'pessoal:dctfweb',       label: 'Declarar DCTFWeb' },
    { key: 'pessoal:fichas',        label: 'Enviar fichas de registro (se houver empregados)' },
    { key: 'pessoal:fgts',          label: 'Cadastro no FGTS Digital' },
    { key: 'pessoal:det',           label: 'Cadastro no DET (Domicílio Eletrônico Trabalhista)' },
    { key: 'pessoal:esocial',       label: 'Conferir eventos do eSocial' },
    { key: 'pessoal:afastamentos',  label: 'Verificar afastamentos, férias e rescisões pendentes' },
  ],
  // Lista do setor fiscal (21/10/2026). DTEC e Livro mantêm as chaves antigas (preserva o que já foi marcado).
  fiscal: [
    { key: 'fiscal:certificado',      label: 'Certificado Digital' },
    { key: 'fiscal:detec',            label: 'Cadastro DTEC' },
    { key: 'fiscal:nfse',             label: 'Cadastro NFS-e' },
    { key: 'fiscal:livro',            label: 'Livro Eletrônico' },
    { key: 'fiscal:ie',               label: 'Inscrição Estadual' },
    { key: 'fiscal:sedif',            label: 'SEDIF-SN' },
    { key: 'fiscal:sintegra',         label: 'SINTEGRA' },
    { key: 'fiscal:codigo-simples',   label: 'Código de Acesso SIMPLES Nacional' },
  ],
  atendente: [
    { key: 'atendente:alvara',     label: 'Emitir as guias de alvará municipal' },
    { key: 'atendente:vigilancia', label: 'Cadastro na vigilância e bombeiros' },
    { key: 'atendente:dominio',    label: 'Cadastro Domínio' },
    { key: 'atendente:acessorias', label: 'Cadastro Acessórias e encaminhar orientações pré-preparadas' },
    { key: 'atendente:rotinas',    label: 'Incluir nas planilhas de rotinas mensais' },
  ],
}

// Atividades por categoria. BPO e Eleitoral ainda não definidas.
const POR_CATEGORIA: Record<string, Partial<Record<SetorId, ChecklistItem[]>>> = {
  'abrir-empresa': BASE,
  'deixar-mei': BASE,
  'atualizacao': BASE,  // 11/11/2026: carteira Nauta atualizando o cadastro
  'trocar-de-contador': {
    ...BASE,
    gerente: [
      ...BASE.gerente,
      { key: 'gerente:contador-antigo', label: 'Dados do contador antigo' },
    ],
  },
}

/** Itens de um setor para uma categoria. */
export function itensDoSetor(setor: SetorId, categoria: string): ChecklistItem[] {
  const cat = POR_CATEGORIA[categoria]
  if (cat) return cat[setor] ?? []
  // Categorias ainda não definidas (BPO, Eleitoral): só o básico do gerente.
  if (setor === 'gerente') return [
    { key: ITEM_CADASTRO,       label: 'Preencher cadastro completo' },
    { key: 'gerente:pagamento', label: 'Conferir pagamento' },
  ]
  return []
}

export function todosItens(categoria: string): ChecklistItem[] {
  return SETORES.flatMap(s => itensDoSetor(s.id, categoria))
}

/** Inclui o item de cadastro automaticamente quando o cadastro está completo. */
export function checksEfetivos(checks: string[], cadastroCompleto: boolean): string[] {
  if (cadastroCompleto && !checks.includes(ITEM_CADASTRO)) return [...checks, ITEM_CADASTRO]
  return checks
}

// Marcador de "setor concluído" (guardado junto dos checks, fora da lista de itens).
export const doneKey = (setor: SetorId) => `${setor}:__done`

export function setorConcluido(setor: SetorId, checks: string[]): boolean {
  return checks.includes(doneKey(setor))
}

/** Todos os itens do setor estão marcados? (habilita o botão Concluir) */
export function setorItensCompletos(setor: SetorId, categoria: string, checks: string[]): boolean {
  const itens = itensDoSetor(setor, categoria)
  return itens.length > 0 && itens.every(i => checks.includes(i.key))
}

/** Gerente concluiu sua parte? (libera os demais setores) */
export function gerenteConcluido(categoria: string, checks: string[]): boolean {
  return setorConcluido('gerente', checks)
}

/** Setores que têm itens nesta categoria. */
export function setoresComItens(categoria: string) {
  return SETORES.filter(s => itensDoSetor(s.id, categoria).length > 0)
}

/** Todos os setores concluíram? (libera o "Concluir onboarding") */
export function tudoConcluido(categoria: string, checks: string[]): boolean {
  const setores = setoresComItens(categoria)
  return setores.length > 0 && setores.every(s => setorConcluido(s.id, checks))
}

/** O cargo pode editar este setor? gerente/admin = todos; demais = só o próprio. */
export function podeEditarSetor(role: string, setor: SetorId): boolean {
  if (role === 'admin' || role === 'gerente') return true
  return role === setor
}
