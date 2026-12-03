import { notFound } from 'next/navigation'
import { fichaPorToken } from '@/lib/admissao'
import { ADM_FUNCIONARIO, ADM_PERGUNTAS, ADM_RESERVADO, ADM_FILHO } from '@/lib/admissao-campos'
import BotaoImprimir from './BotaoImprimir'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Ficha admissional', robots: { index: false, follow: false } }

// 03/12/2026 (usuário: "crie um ícone para visualizar o documento ... para imprimirmos"): a ficha preenchida no formato do
// FORMULÁRIO DE ADMISSÃO (Word), pronta para imprimir. Acesso só pelo token do link (o mesmo mandado ao cliente).
const dataBr = (v: unknown) => { const s = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : s }
const val = (d: Record<string, unknown>, k: string, tipo?: string) => {
  const v = d[k]; const s = tipo === 'data' ? dataBr(v) : String(v ?? '')
  return tipo === 'dinheiro' && s ? `R$ ${s}` : s
}

const TD = { border: '1px solid #333', padding: '5px 7px', fontSize: 12, verticalAlign: 'top' as const }
const LB = { ...TD, background: '#eef1f5', fontWeight: 700, width: '22%' }

export default async function FichaImpressaPage({ params }: { params: { token: string } }) {
  const f = await fichaPorToken(params.token)
  if (!f) notFound()
  const d = (f.dados ?? {}) as Record<string, unknown>
  if (!f.preenchido_em) return <div style={{ padding: 40, fontFamily: 'Arial' }}>Esta ficha ainda não foi preenchida pelo cliente.</div>
  const filhos = (Array.isArray(d.adm_filhos) ? d.adm_filhos : []) as Record<string, unknown>[]
  const pares = (cs: typeof ADM_FUNCIONARIO) => {
    const linhas: (typeof ADM_FUNCIONARIO)[] = []
    for (let i = 0; i < cs.length; i += 2) linhas.push(cs.slice(i, i + 2))
    return linhas
  }
  return (
    <div style={{ background: '#fff', color: '#111', fontFamily: 'Arial, Helvetica, sans-serif', minHeight: '100vh' }}>
      <style>{'@media print { .nao-imprimir { display: none !important } @page { margin: 12mm } }'}</style>
      <div className="nao-imprimir" style={{ display: 'flex', justifyContent: 'center', padding: 12, background: '#0e2240' }}>
        <BotaoImprimir />
      </div>
      <div style={{ maxWidth: 800, margin: '0 auto', padding: '20px 16px' }}>
        <h1 style={{ textAlign: 'center', fontSize: 18, margin: '0 0 12px', letterSpacing: 1 }}>FICHA ADMISSIONAL</h1>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 10 }}><tbody>
          <tr><td style={LB}>EMPRESA</td><td style={TD}>{val(d, 'adm_empresa')}</td></tr>
        </tbody></table>

        <h2 style={{ fontSize: 13, margin: '14px 0 6px' }}>INFORMAÇÕES DO FUNCIONÁRIO</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
          {pares(ADM_FUNCIONARIO).map((par, i) => (
            <tr key={i}>
              {par.map(c => [<td key={c.k + 'l'} style={LB}>{c.label}</td>, <td key={c.k} style={TD} colSpan={par.length === 1 ? 3 : 1}>{val(d, c.k, c.tipo)}</td>])}
            </tr>
          ))}
          <tr><td style={LB}>Filhos menores</td><td style={TD} colSpan={3}>{val(d, 'adm_filhos_menores')}</td></tr>
        </tbody></table>

        {filhos.length > 0 && <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}><tbody>
          <tr>{ADM_FILHO.map(c => <td key={c.k} style={{ ...LB, width: 'auto' }}>{c.label}</td>)}</tr>
          {filhos.map((fi, i) => <tr key={i}>{ADM_FILHO.map(c => <td key={c.k} style={TD}>{val(fi, c.k, c.tipo)}</td>)}</tr>)}
        </tbody></table>}

        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}><tbody>
          {ADM_PERGUNTAS.map(c => (
            <tr key={c.k}><td style={{ ...LB, width: '70%' }}>{c.label.toUpperCase()}</td><td style={TD}>{val(d, c.k)}</td></tr>
          ))}
        </tbody></table>

        <h2 style={{ fontSize: 13, margin: '14px 0 6px' }}>RESERVADO À EMPRESA</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
          {ADM_RESERVADO.map(c => <tr key={c.k}><td style={LB}>{c.label.replace(/ \(ex\..*\)$/, '')}</td><td style={TD}>{val(d, c.k, c.tipo)}</td></tr>)}
        </tbody></table>

        <table style={{ width: '100%', marginTop: 50 }}><tbody><tr>
          <td style={{ width: '45%', borderTop: '1px solid #333', textAlign: 'center', fontSize: 12, paddingTop: 4 }}>EMPREGADOR</td>
          <td style={{ width: '10%' }} />
          <td style={{ width: '45%', borderTop: '1px solid #333', textAlign: 'center', fontSize: 12, paddingTop: 4 }}>EMPREGADO</td>
        </tr></tbody></table>
        <p style={{ fontSize: 10, color: '#666', marginTop: 24 }}>
          Preenchida pelo cliente em {new Date(f.preenchido_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} · Nauta Contabilidade
        </p>
      </div>
    </div>
  )
}
