import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// Público (formulário de cadastro do cliente): consulta o cartão CNPJ na BrasilAPI pelo servidor
// (do navegador a BrasilAPI às vezes recusa por CORS). Devolve só dados públicos da Receita.
export async function GET(_req: NextRequest, { params }: { params: { cnpj: string } }) {
  const d = String(params.cnpj || '').replace(/\D/g, '')
  if (d.length !== 14) return NextResponse.json({ error: 'CNPJ inválido' }, { status: 400 })
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${d}`, { signal: AbortSignal.timeout(15000), cache: 'no-store', headers: { 'User-Agent': 'NautaCadastro/1.0', Accept: 'application/json' } })
    if (!r.ok) return NextResponse.json({ error: 'CNPJ não encontrado' }, { status: 404 })
    const j = await r.json()
    const cep = String(j.cep ?? '').replace(/\D/g, '')
    return NextResponse.json({
      razao_social: j.razao_social ?? '', nome_fantasia: j.nome_fantasia ?? '',
      logradouro: [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(' ').trim(), numero: String(j.numero ?? ''),
      bairro: j.bairro ?? '', cep: cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : '',
      municipio: j.municipio ?? '', uf: j.uf ?? '', telefone: String(j.ddd_telefone_1 ?? '').replace(/\D/g, ''),
      atividade: j.cnae_fiscal_descricao ?? '', email: j.email ?? '',
    })
  } catch { return NextResponse.json({ error: 'Consulta indisponível' }, { status: 502 }) }
}
