import { notFound } from 'next/navigation'
import { fichaPorToken } from '@/lib/admissao'
import { ADM_FUNCIONARIO, ADM_PERGUNTAS, ADM_RESERVADO, ADM_FILHO, type CampoAdm } from '@/lib/admissao-campos'
import BotaoImprimir from './BotaoImprimir'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Ficha admissional', robots: { index: false, follow: false } }

// 03/12/2026 (usuário: "crie um ícone para visualizar o documento ... para imprimirmos" e "o documento de retorno pode ser
// mais bonitinho e organizado"): ficha preenchida em formato de documento A4, com a cara da Nauta. Acesso só pelo token.
const MARINHO = '#0e2240', LARANJA = '#F47920', BORDA = '#dfe5ee', CINZA = '#64748b'
const dataBr = (v: unknown) => { const s = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : s }
const val = (d: Record<string, unknown>, c: CampoAdm) => {
  const v = d[c.k]; const s = c.tipo === 'data' ? dataBr(v) : String(v ?? '')
  return c.tipo === 'dinheiro' && s ? `R$ ${s}` : s
}
const rotulo = (l: string) => l.replace(/ \(ex\..*\)$/, '').replace(/ \(cidade\/UF\)$/, '').replace(/ É obrigatório\.$/, '')

function Secao({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 18, breakInside: 'avoid' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ width: 22, height: 22, borderRadius: 6, background: LARANJA, color: '#fff', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>
        <h2 style={{ margin: 0, fontSize: 13, fontWeight: 800, color: MARINHO, letterSpacing: 0.6, textTransform: 'uppercase' }}>{titulo}</h2>
        <div style={{ flex: 1, height: 1, background: BORDA }} />
      </div>
      {children}
    </section>
  )
}

function Grade({ itens: entrada }: { itens: [string, string, boolean?][] }) {
  // campo que ficaria sozinho na linha (antes de um largo ou no fim) ocupa a linha toda — sem buraco na grade
  let col = 0
  const itens = entrada.map((it, i) => {
    if (it[2]) { col = 0; return it }
    const proxLargo = i === entrada.length - 1 || !!entrada[i + 1][2]
    if (col === 0 && proxLargo) return [it[0], it[1], true] as [string, string, boolean]
    col = col === 0 ? 1 : 0
    return it
  })
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', border: `1px solid ${BORDA}`, borderRadius: 8, overflow: 'hidden' }}>
      {itens.map(([l, v, largo], i) => (
        <div key={i} style={{ gridColumn: largo ? 'span 2' : undefined, padding: '7px 10px', borderBottom: `1px solid ${BORDA}`, borderRight: largo ? 'none' : `1px solid ${BORDA}`, background: '#fff' }}>
          <div style={{ fontSize: 9.5, color: CINZA, textTransform: 'uppercase', letterSpacing: 0.4, fontWeight: 700 }}>{l}</div>
          <div style={{ fontSize: 12.5, color: '#0f172a', marginTop: 2, minHeight: 16, fontWeight: 600 }}>{v || '—'}</div>
        </div>
      ))}
    </div>
  )
}

function SimNao({ v }: { v: string }) {
  const sim = v === 'Sim', nao = v === 'Não'
  return (
    <span style={{ display: 'inline-block', minWidth: 44, textAlign: 'center', fontSize: 11, fontWeight: 800, padding: '2px 10px', borderRadius: 999,
      background: sim ? '#dcfce7' : nao ? '#f1f5f9' : '#fff7ed', color: sim ? '#166534' : nao ? '#475569' : '#9a3412', border: `1px solid ${sim ? '#86efac' : nao ? '#cbd5e1' : '#fdba74'}` }}>
      {v || '—'}
    </span>
  )
}

export default async function FichaImpressaPage({ params }: { params: { token: string } }) {
  const f = await fichaPorToken(params.token)
  if (!f) notFound()
  const d = (f.dados ?? {}) as Record<string, unknown>
  if (!f.preenchido_em) return <div style={{ padding: 40, fontFamily: 'Arial' }}>Esta ficha ainda não foi preenchida pelo cliente.</div>
  const filhos = (Array.isArray(d.adm_filhos) ? d.adm_filhos : []) as Record<string, unknown>[]
  const preench = new Date(f.preenchido_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
  const g = (cs: CampoAdm[]) => cs.map(c => [rotulo(c.label), val(d, c), !!c.largo] as [string, string, boolean])

  return (
    <div style={{ background: '#eef1f6', minHeight: '100vh', fontFamily: 'Inter, Arial, Helvetica, sans-serif', color: '#0f172a' }}>
      <style>{`@media print { .nao-imprimir { display: none !important } body, .fundo { background: #fff !important }
        .folha { box-shadow: none !important; margin: 0 !important; border-radius: 0 !important }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact } @page { size: A4; margin: 10mm } }`}</style>
      <div className="nao-imprimir" style={{ display: 'flex', justifyContent: 'center', gap: 10, padding: 12, background: MARINHO }}>
        <BotaoImprimir />
      </div>
      <div className="fundo" style={{ padding: '20px 12px 40px' }}>
        <div className="folha" style={{ maxWidth: 794, margin: '0 auto', background: '#fff', borderRadius: 10, boxShadow: '0 4px 24px rgba(15,23,42,.10)', overflow: 'hidden' }}>
          {/* cabeçalho */}
          <div style={{ background: MARINHO, color: '#fff', padding: '18px 26px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-branca.png" alt="Nauta Contabilidade" style={{ height: 34, width: 'auto' }} />
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1 }}>FICHA ADMISSIONAL</div>
              <div style={{ fontSize: 11, color: '#aebed6', marginTop: 2 }}>Preenchida em {preench}</div>
            </div>
          </div>
          <div style={{ height: 4, background: LARANJA }} />

          <div style={{ padding: '6px 26px 26px' }}>
            {/* destaque */}
            <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
              {[['Funcionário', String(d.adm_nome ?? '')], ['Cargo', String(d.adm_cargo ?? '')], ['Admissão', dataBr(d.adm_data_admissao)]].map(([l, v]) => (
                <div key={l} style={{ background: '#f8fafc', border: `1px solid ${BORDA}`, borderLeft: `4px solid ${LARANJA}`, borderRadius: 8, padding: '8px 12px' }}>
                  <div style={{ fontSize: 9.5, color: CINZA, textTransform: 'uppercase', fontWeight: 700, letterSpacing: 0.4 }}>{l}</div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: MARINHO, marginTop: 2 }}>{v || '—'}</div>
                </div>
              ))}
            </div>

            <Secao n={1} titulo="Empregador"><Grade itens={[['Empresa', String(d.adm_empresa ?? ''), true]]} /></Secao>
            <Secao n={2} titulo="Dados do funcionário"><Grade itens={g(ADM_FUNCIONARIO)} /></Secao>

            <Secao n={3} titulo="Filhos menores">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: filhos.length ? 8 : 0, fontSize: 12.5 }}>
                Possui filhos menores? <SimNao v={String(d.adm_filhos_menores ?? '')} />
              </div>
              {filhos.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, border: `1px solid ${BORDA}` }}>
                  <thead><tr style={{ background: '#f1f5f9' }}>
                    {ADM_FILHO.map(c => <th key={c.k} style={{ textAlign: 'left', padding: '6px 8px', fontSize: 9.5, color: CINZA, textTransform: 'uppercase', borderBottom: `1px solid ${BORDA}` }}>{rotulo(c.label)}</th>)}
                  </tr></thead>
                  <tbody>{filhos.map((fi, i) => <tr key={i}>{ADM_FILHO.map(c => <td key={c.k} style={{ padding: '6px 8px', borderBottom: `1px solid ${BORDA}`, fontWeight: 600 }}>{val(fi, c) || '—'}</td>)}</tr>)}</tbody>
                </table>
              )}
            </Secao>

            <Secao n={4} titulo="Outras informações">
              <div style={{ border: `1px solid ${BORDA}`, borderRadius: 8, overflow: 'hidden' }}>
                {ADM_PERGUNTAS.map((c, i) => (
                  <div key={c.k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '7px 12px', fontSize: 12.5,
                    background: i % 2 ? '#fafbfd' : '#fff', borderBottom: i < ADM_PERGUNTAS.length - 1 ? `1px solid ${BORDA}` : 'none' }}>
                    <span>{rotulo(c.label)}{c.k === 'adm_atestado' && <b style={{ color: '#b91c1c' }}> (obrigatório)</b>}</span>
                    <SimNao v={String(d[c.k] ?? '')} />
                  </div>
                ))}
              </div>
            </Secao>

            <Secao n={5} titulo="Reservado à empresa"><Grade itens={g(ADM_RESERVADO)} /></Secao>

            {/* 03/12/2026 (2) (usuário): só o EMPREGADO assina a dele (sem Autentique por enquanto: declaração com data/hora) */}
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 56, breakInside: 'avoid' }}>
              <div style={{ width: '55%', textAlign: 'center' }}>
                <div style={{ borderTop: `1px solid ${MARINHO}`, paddingTop: 6, fontSize: 12, fontWeight: 700, color: MARINHO }}>{String(d.adm_nome ?? '') || ' '}</div>
                <div style={{ fontSize: 10, color: CINZA, textTransform: 'uppercase', letterSpacing: 0.5 }}>Empregado</div>
                {d.adm_declaracao === true && !!d.func_em && <div style={{ fontSize: 10, color: CINZA, marginTop: 4 }}>
                  Declaração de veracidade aceita eletronicamente em {new Date(String(d.func_em)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}</div>}
              </div>
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${BORDA}`, padding: '8px 26px', fontSize: 10, color: CINZA, display: 'flex', justifyContent: 'space-between' }}>
            <span>Nauta Contabilidade · Departamento Pessoal</span>
            <span>Documento gerado a partir da ficha preenchida pelo cliente</span>
          </div>
        </div>
      </div>
    </div>
  )
}
