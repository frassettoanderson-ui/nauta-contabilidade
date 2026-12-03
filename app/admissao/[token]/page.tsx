'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Image from 'next/image'
import { Loader2, Check, Plus, Trash2, Copy, PenLine } from 'lucide-react'
import { ADM_EMPRESA, ADM_FUNCIONARIO, ADM_PERGUNTAS, ADM_RESERVADO, ADM_RESP, ADM_FILHO, MAX_FILHOS, type CampoAdm } from '@/lib/admissao-campos'

// 03/12/2026 (usuário): Ficha Admissional (FORMULÁRIO DE ADMISSÃO.docx) para o cliente preencher, com a cara da Nauta.
// Visual igual à ficha de cadastro (components/cadastro/FichaPublica): fundo claro, cartões brancos, marinho e laranja.
const MARINHO = '#0e2240', LARANJA = '#F47920'
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']
type Dados = Record<string, string>
type Filho = Record<string, string>

const so = (v: string) => v.replace(/\D/g, '')
function mascara(tipo: CampoAdm['tipo'], v: string) {
  if (tipo === 'cpf') { const d = so(v).slice(0, 11); return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2') }
  if (tipo === 'fone') { const d = so(v).slice(0, 11); return d.length > 6 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d }
  if (tipo === 'cep') { const d = so(v).slice(0, 8); return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d }
  if (tipo === 'dinheiro') { const d = so(v).slice(0, 11); if (!d) return ''; const n = (Number(d) / 100).toFixed(2); return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) }
  return v
}

// fora do componente (senão remonta a cada tecla e o campo perde o foco)
function Pagina({ children }: { children: React.ReactNode }) {
  return <div className="sys-theme min-h-screen" style={{ background: '#f3f5f9' }}>{children}</div>
}
function Secao({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl p-5 mb-4 bg-white" style={{ border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(15,23,42,0.06)' }}>
      <div className="mb-4 pl-3" style={{ borderLeft: `3px solid ${LARANJA}` }}>
        <h2 className="text-[15px] font-bold" style={{ color: MARINHO }}>{titulo}</h2>
        {subtitulo && <p className="text-xs mt-0.5" style={{ color: '#64748b' }}>{subtitulo}</p>}
      </div>
      {children}
    </div>
  )
}
const INP = 'w-full h-10 rounded-lg px-3 text-sm outline-none'
const INP_ST = { background: '#fff', border: '1px solid #cbd5e1', color: '#1e293b' }

function Campo({ c, valor, onChange, onBlur }: { c: CampoAdm; valor: string; onChange: (v: string) => void; onBlur?: () => void }) {
  const rot = <label className="block text-xs font-bold mb-1" style={{ color: MARINHO }}>{c.label}{c.obrig && <span style={{ color: '#dc2626' }}> *</span>}</label>
  if (c.tipo === 'simnao') return (
    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 py-2" style={{ borderBottom: '1px solid #eef2f7' }}>
      <span className="text-sm" style={{ color: '#1e293b' }}>{c.label}{c.obrig && <span style={{ color: '#dc2626' }}> *</span>}</span>
      <div className="flex gap-2">
        {['Sim', 'Não'].map(o => (
          <button key={o} type="button" onClick={() => onChange(o)} className="h-8 px-4 rounded-lg text-xs font-bold"
            style={valor === o ? { background: LARANJA, color: '#fff' } : { background: '#fff', color: MARINHO, border: '1px solid #cbd5e1' }}>{o}</button>
        ))}
      </div>
    </div>
  )
  return (
    <div className={c.largo ? 'sm:col-span-2' : ''}>
      {rot}
      {c.tipo === 'select' || c.tipo === 'uf'
        ? <select value={valor} onChange={e => onChange(e.target.value)} className={INP} style={INP_ST}>
            <option value="">Selecione…</option>
            {(c.tipo === 'uf' ? UFS : c.opcoes ?? []).map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        : <input value={valor} type={c.tipo === 'data' ? 'date' : 'text'} inputMode={c.tipo === 'cpf' || c.tipo === 'cep' || c.tipo === 'dinheiro' || c.tipo === 'fone' ? 'numeric' : undefined}
            onChange={e => onChange(mascara(c.tipo, e.target.value))} onBlur={onBlur} className={INP} style={INP_ST}
            placeholder={c.tipo === 'cpf' ? '000.000.000-00' : c.tipo === 'cep' ? '00000-000' : c.tipo === 'dinheiro' ? '0,00' : ''} />}
    </div>
  )
}

// 03/12/2026 (usuário): "mandamos para o empregador, ele manda para o funcionário, que preenche e devolve; o empregador preenche
// a parte dele" + assinatura só do empregador, pela Autentique (código por SMS). Mesmo link, 2 etapas:
//   etapa ''            → funcionário: dados pessoais, filhos e perguntas → "Enviar ao empregador"
//   etapa 'funcionario' → empregador: confere, preenche empresa/reservado/quem assina → "Concluir e assinar" (Autentique)
const dataBr = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v!.split('-').reverse().join('/') : (v ?? '')

export default function FichaAdmissaoPage() {
  const { token } = useParams<{ token: string }>()
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [d, setD] = useState<Dados>({})
  const [filhos, setFilhos] = useState<Filho[]>([{}])
  const [etapa, setEtapa] = useState('')
  const [concluida, setConcluida] = useState(false)
  const [assinar, setAssinar] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [fim, setFim] = useState<'' | 'funcionario' | 'empregador'>('')
  const [aviso, setAviso] = useState('')
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    fetch(`/api/admissao/${token}`).then(async r => {
      if (!r.ok) { setErro('Este link não é válido. Peça um novo link para a Nauta Contabilidade.'); return }
      const j = await r.json()
      const dados = (j.dados ?? {}) as Record<string, unknown>
      const base: Dados = {}
      for (const [k, v] of Object.entries(dados)) if (typeof v === 'string') base[k] = v
      setD(base); setEtapa(String(j.etapa ?? '')); setConcluida(!!j.preenchido); setAssinar(j.assinar ?? null)
      if (Array.isArray(dados.adm_filhos) && dados.adm_filhos.length) setFilhos(dados.adm_filhos as Filho[])
    }).catch(() => setErro('Não foi possível abrir a ficha. Tente de novo em instantes.')).finally(() => setLoading(false))
  }, [token])

  const set = (k: string, v: string) => setD(x => ({ ...x, [k]: v }))
  const buscarCep = async () => {
    const cep = so(d.adm_cep ?? ''); if (cep.length !== 8) return
    try {
      const j = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`)).json()
      if (j.erro) return
      setD(x => ({ ...x, adm_endereco: x.adm_endereco || j.logradouro || '', adm_bairro: x.adm_bairro || j.bairro || '', adm_cidade: j.localidade || x.adm_cidade || '', adm_uf: j.uf || x.adm_uf || '' }))
    } catch { /* sem CEP automático */ }
  }

  async function enviar(qual: 'funcionario' | 'empregador') {
    setMsg(''); setSaving(true)
    try {
      const corpo = qual === 'funcionario' ? { ...d, adm_filhos: filhos, etapa: qual } : { ...d, etapa: qual }
      const r = await fetch(`/api/admissao/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg(j.error || 'Não foi possível enviar. Confira os campos.'); if (j.assinar) setAssinar(j.assinar); return }
      window.scrollTo({ top: 0 })
      if (qual === 'empregador' && j.assinar) { window.location.href = j.assinar; return }
      if (j.aviso) setAviso(j.aviso)
      setFim(qual)
    } catch { setMsg('Sem conexão. Tente de novo.') } finally { setSaving(false) }
  }

  const copiar = async () => { try { await navigator.clipboard.writeText(window.location.href); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* sem cópia */ } }

  if (loading) return <Pagina><div className="flex items-center justify-center min-h-screen"><Loader2 className="animate-spin" style={{ color: LARANJA }} /></div></Pagina>
  if (erro) return <Pagina><div className="flex items-center justify-center min-h-screen px-4"><p className="text-sm text-center" style={{ color: MARINHO }}>{erro}</p></div></Pagina>

  const Cartao = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
    <Pagina><div className="flex items-center justify-center min-h-screen px-4">
      <div className="bg-white rounded-xl p-8 text-center max-w-md" style={{ border: '1px solid #e2e8f0' }}>
        <div className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: '#dcfce7' }}><Check style={{ color: '#16a34a' }} /></div>
        <h1 className="text-lg font-bold mb-2" style={{ color: MARINHO }}>{titulo}</h1>
        {children}
      </div>
    </div></Pagina>
  )
  const BotaoAssinar = ({ link }: { link: string }) => (
    <a href={link} className="mt-4 inline-flex items-center gap-2 h-11 px-6 rounded-xl font-bold" style={{ background: LARANJA, color: '#fff' }}><PenLine size={16} /> Assinar a ficha</a>
  )

  // fim da etapa do funcionário: devolver o link ao empregador
  if (fim === 'funcionario') return (
    <Cartao titulo="Pronto! Seus dados foram enviados.">
      <p className="text-sm" style={{ color: '#64748b' }}>Agora <b>devolva este mesmo link ao seu empregador</b> para ele completar a parte da empresa e assinar.</p>
      <button onClick={copiar} className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-bold" style={{ background: MARINHO, color: '#fff' }}>
        {copiado ? <Check size={15} /> : <Copy size={15} />} {copiado ? 'Link copiado' : 'Copiar o link'}
      </button>
    </Cartao>
  )
  if (fim === 'empregador' || concluida) return (
    <Cartao titulo={assinar ? 'Ficha concluída — falta assinar' : 'Ficha concluída'}>
      <p className="text-sm" style={{ color: '#64748b' }}>
        {assinar ? 'Clique abaixo para assinar. Você vai receber um código por SMS no celular informado.' : (aviso || 'A Nauta Contabilidade recebeu a ficha admissional e já vai cuidar do registro.')}
      </p>
      {assinar && <BotaoAssinar link={assinar} />}
    </Cartao>
  )

  const grade = (cs: CampoAdm[], onBlurCep?: boolean) => (
    <div className="grid sm:grid-cols-2 gap-3">
      {cs.map(c => <Campo key={c.k} c={c} valor={d[c.k] ?? ''} onChange={v => set(c.k, v)} onBlur={onBlurCep && c.tipo === 'cep' ? buscarCep : undefined} />)}
    </div>
  )
  const BOTAO = (texto: string, qual: 'funcionario' | 'empregador') => (
    <button onClick={() => enviar(qual)} disabled={saving}
      className="w-full h-12 font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 mt-2 transition hover:brightness-95"
      style={{ background: LARANJA, color: '#fff', boxShadow: '0 4px 12px rgba(244,121,32,0.35)' }}>
      {saving ? <Loader2 size={18} className="animate-spin" /> : texto}
    </button>
  )
  const empregador = etapa === 'funcionario'

  return (
    <Pagina>
      <div className="px-4 pt-8 pb-16" style={{ background: MARINHO }}>
        <div className="max-w-2xl mx-auto flex flex-col items-center">
          <Image src="/logo-branca.png" alt="Nauta" width={150} height={45} className="h-10 w-auto object-contain mb-3" priority />
          <h1 className="text-xl font-bold text-center" style={{ color: '#fff' }}>Ficha admissional</h1>
          <div className="flex items-center gap-2 mt-3 text-xs font-bold">
            <span className="rounded-full px-3 py-1" style={empregador ? { background: 'rgba(255,255,255,.12)', color: '#aebed6' } : { background: LARANJA, color: '#fff' }}>1. Funcionário</span>
            <span style={{ color: '#aebed6' }}>→</span>
            <span className="rounded-full px-3 py-1" style={empregador ? { background: LARANJA, color: '#fff' } : { background: 'rgba(255,255,255,.12)', color: '#aebed6' }}>2. Empregador assina</span>
          </div>
          <p className="text-sm text-center mt-3" style={{ color: '#aebed6' }}>
            {empregador ? 'O funcionário já preencheu os dados dele. Confira, complete a parte da empresa e assine.' : 'Empregador: encaminhe este link ao funcionário. Funcionário: preencha seus dados e devolva o link ao empregador.'}
          </p>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 -mt-10 pb-10">
        {!empregador ? <>
          <Secao titulo="Seus dados (funcionário)">{grade(ADM_FUNCIONARIO, true)}</Secao>
          <Secao titulo="Filhos menores" subtitulo="Filhos menores de 14 anos (salário-família) e dependentes.">
            <div className="grid sm:grid-cols-2 gap-3">
              <Campo c={{ k: 'adm_filhos_menores', label: 'Possui filhos menores?', tipo: 'simnao', obrig: true }} valor={d.adm_filhos_menores ?? ''} onChange={v => set('adm_filhos_menores', v)} />
            </div>
            {d.adm_filhos_menores === 'Sim' && <>
              {filhos.map((f, i) => (
                <div key={i} className="rounded-lg p-3 mt-3" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold" style={{ color: MARINHO }}>Filho(a) {i + 1}</span>
                    {filhos.length > 1 && <button type="button" onClick={() => setFilhos(fs => fs.filter((_, j) => j !== i))} className="text-xs flex items-center gap-1" style={{ color: '#dc2626' }}><Trash2 size={12} /> remover</button>}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {ADM_FILHO.map(c => <Campo key={c.k} c={c} valor={f[c.k] ?? ''} onChange={v => setFilhos(fs => fs.map((x, j) => j === i ? { ...x, [c.k]: v } : x))} />)}
                  </div>
                </div>
              ))}
              {filhos.length < MAX_FILHOS && <button type="button" onClick={() => setFilhos(fs => [...fs, {}])} className="mt-3 h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1" style={{ background: '#fff', color: LARANJA, border: `1px solid ${LARANJA}` }}><Plus size={14} /> Adicionar filho(a)</button>}
            </>}
          </Secao>
          <Secao titulo="Outras informações">{grade(ADM_PERGUNTAS)}</Secao>
          {msg && <p className="text-sm mb-3 rounded-lg p-3" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>{msg}</p>}
          {BOTAO('Enviar ao empregador', 'funcionario')}
        </> : <>
          <Secao titulo="Dados do funcionário" subtitulo="Preenchidos pelo funcionário — confira.">
            <div className="grid sm:grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {ADM_FUNCIONARIO.map(c => (
                <div key={c.k} className={c.largo ? 'sm:col-span-2' : ''}>
                  <span className="block text-[10px] font-bold uppercase" style={{ color: '#64748b' }}>{c.label}</span>
                  <span className="font-semibold" style={{ color: '#0f172a' }}>{(c.tipo === 'data' ? dataBr(d[c.k]) : d[c.k]) || '—'}</span>
                </div>
              ))}
              <div className="sm:col-span-2"><span className="block text-[10px] font-bold uppercase" style={{ color: '#64748b' }}>Filhos menores</span>
                <span className="font-semibold">{d.adm_filhos_menores || '—'}{d.adm_filhos_menores === 'Sim' ? ` (${filhos.filter(f => f.nome).length})` : ''}</span></div>
              {ADM_PERGUNTAS.map(c => (
                <div key={c.k} className="sm:col-span-2 flex justify-between border-t pt-1" style={{ borderColor: '#eef2f7' }}>
                  <span style={{ color: '#475569' }}>{c.label}</span><b>{d[c.k] || '—'}</b>
                </div>
              ))}
            </div>
          </Secao>
          <Secao titulo="Empregador">{grade(ADM_EMPRESA)}</Secao>
          <Secao titulo="Reservado à empresa">{grade(ADM_RESERVADO)}</Secao>
          <Secao titulo="Assinatura" subtitulo="Só o empregador assina. Depois de concluir, você vai para a assinatura e recebe um código por SMS no celular abaixo.">{grade(ADM_RESP)}</Secao>
          {msg && <p className="text-sm mb-3 rounded-lg p-3" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>{msg}</p>}
          {assinar && <div className="text-center mb-2"><BotaoAssinar link={assinar} /></div>}
          {BOTAO('Concluir e assinar', 'empregador')}
        </>}
        <p className="text-[11px] text-center mt-4" style={{ color: '#94a3b8' }}>Nauta Contabilidade · seus dados ficam protegidos e são usados só para o registro do funcionário.</p>
      </div>
    </Pagina>
  )
}
