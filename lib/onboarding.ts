// Mapeamento de interesse do lead → categoria (slug) do Onboarding — client-safe.

export const ONBOARDING_CATEGORIAS: { slug: string; label: string; interesse: string }[] = [
  { slug: 'trocar-de-contador',       label: 'Trocar de contador',      interesse: 'Trocar de contador' },
  { slug: 'abrir-empresa',            label: 'Abrir minha empresa',     interesse: 'Abrir minha empresa' },
  { slug: 'abrir-mei',                label: 'Abrir MEI',               interesse: 'Abrir MEI' },
  // 16/11/2026 (usuário): link de abertura de sociedade unipessoal de advocacia
  { slug: 'abrir-advocacia',          label: 'Sociedade de advocacia',  interesse: 'Abrir sociedade unipessoal de advocacia' },
  { slug: 'deixar-mei',               label: 'Deixar de ser MEI',       interesse: 'Deixar de ser MEI' },
  { slug: 'bpo-financeiro',           label: 'BPO Financeiro',          interesse: 'BPO Financeiro' },
  { slug: 'contabilidade-eleitoral',  label: 'Contabilidade Eleitoral', interesse: 'Contabilidade Eleitoral' },
  // 11/11/2026 (usuário): clientes da carteira Nauta postos no onboarding para atualizar o cadastro
  { slug: 'atualizacao',              label: 'ATUALIZAÇÃO',             interesse: 'Atualização' },
]

/** Converte o interesse do lead no slug da categoria de onboarding. null se não houver (ex.: "Outro"). */
export function categoriaFromInteresse(interesse?: string | null): string | null {
  if (!interesse) return null
  const c = ONBOARDING_CATEGORIAS.find(x => x.interesse.toLowerCase() === interesse.trim().toLowerCase())
  return c?.slug ?? null
}

export const ONBOARDING_ETAPAS = ['Etapa 1', 'Etapa 2', 'Etapa 3', 'Etapa 4']
