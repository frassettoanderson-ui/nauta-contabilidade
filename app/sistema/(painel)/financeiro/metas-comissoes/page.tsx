'use client'

// Nauta (14/11/2026): "Cadastrar meta" e "Comissões" viraram UMA opção, dentro do Financeiro.
// Mesmas telas de antes (Comercial › Cadastrar meta e Comercial › Comissões), uma embaixo da outra.
import CadastrarMetaPage from '../../comercial/meta/page'
import ComissoesPage from '../../comercial/comissoes/page'

export default function MetasComissoesPage() {
  return (
    <>
      <CadastrarMetaPage />
      <div className="mx-6 lg:mx-8 border-t" style={{ borderColor: 'var(--sys-border)' }} />
      <ComissoesPage />
    </>
  )
}
