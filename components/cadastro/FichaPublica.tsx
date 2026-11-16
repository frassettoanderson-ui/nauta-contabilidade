'use client'

import { Fragment, useEffect, useState } from 'react'
import Image from 'next/image'
import { Loader2, Check, AlertCircle, Upload } from 'lucide-react'
import { CLI_FIELDS, EMP_FIELDS, SOCIO_FIELDS } from '@/lib/cadastro'
import SmartField from '@/components/cadastro/SmartField'
import { maskPhone, type CEPData } from '@/lib/form-masks'

type Obj = Record<string, unknown>

// 09/11/2026 (usuário): o link se molda à necessidade — 1ª pergunta do formulário. Abertura não pede CNPJ etc.
// value = mesmo texto do "interesse" do lead no comercial (lib/crm-config.ts INTERESSES).
type Nec = { v: string; titulo: string; desc: string; esconde: string[]; rotulos?: Record<string, string>; empTitulo?: string; semSocios?: boolean }
const NECESSIDADES: Nec[] = [
  { v: 'Abrir minha empresa', titulo: 'Abrir uma empresa', desc: 'Ainda não tenho CNPJ', esconde: ['emp_cnpj', 'emp_regime'],
    empTitulo: 'Empresa que vamos abrir', rotulos: { emp_nome: 'Nome desejado para a empresa', emp_fantasia: 'Nome fantasia (se já tiver)', emp_endereco: 'Endereço onde a empresa vai funcionar', emp_atividade: 'O que a empresa vai fazer' } },
  { v: 'Abrir MEI', titulo: 'Abrir um MEI', desc: 'Microempreendedor individual', esconde: ['emp_cnpj', 'emp_regime', 'emp_capital_social', 'emp_edificacao'], semSocios: true,
    empTitulo: 'MEI que vamos abrir', rotulos: { emp_nome: 'Nome desejado para o MEI', emp_fantasia: 'Nome fantasia (se já tiver)', emp_endereco: 'Endereço onde vai trabalhar', emp_atividade: 'O que você vai fazer' } },
  // 16/11/2026 (usuário): sociedade unipessoal de advocacia — abertura com UM titular (o advogado), sem sócios 2/3
  { v: 'Abrir sociedade unipessoal de advocacia', titulo: 'Abrir sociedade unipessoal de advocacia', desc: 'Sociedade individual de advocacia', esconde: ['emp_cnpj', 'emp_regime', 'emp_atividade'], semSocios: true,
    empTitulo: 'Sociedade que vamos abrir', rotulos: { emp_nome: 'Nome desejado (ex.: Fulano de Tal Sociedade Individual de Advocacia)', emp_fantasia: 'Nome fantasia (se já tiver)', emp_endereco: 'Endereço onde a sociedade vai funcionar', emp_atividade: 'Áreas de atuação' } },
  { v: 'Trocar de contador', titulo: 'Trocar de contador', desc: 'Já tenho empresa com CNPJ', esconde: [] },
  { v: 'Deixar de ser MEI', titulo: 'Deixar de ser MEI', desc: 'Meu MEI vai virar ME/LTDA', esconde: [], rotulos: { emp_nome: 'Nome atual do MEI', emp_cnpj: 'CNPJ do MEI' } },
  { v: 'BPO Financeiro', titulo: 'BPO Financeiro', desc: 'Gestão financeira da empresa', esconde: [] },
  { v: 'Atualização', titulo: 'Atualização cadastral', desc: 'Atualizar os dados da empresa', esconde: [] },
  { v: 'Outro', titulo: 'Outro serviço', desc: 'Alteração, regularização…', esconde: [] },
]
// 16/11/2026 (usuário): o CLIENTE não escolhe mais o serviço — vale o que a equipe escolheu ao gerar o link
// (ou o interesse do lead). Sem nenhum, abre a ficha completa ("Outro").
const necDe = (v: unknown) => NECESSIDADES.find(n => n.v.toLowerCase() === String(v ?? '').trim().toLowerCase()) ?? NECESSIDADES.find(n => n.v === 'Outro')!
const ehMei = (n: Nec | null) => n?.v === 'Abrir MEI'
const ehAdv = (n: Nec | null) => n?.v === 'Abrir sociedade unipessoal de advocacia'
// titular/sócio 1 pode ser outra pessoa (não quem preenche): sociedades com sócios e a sociedade de advocacia
const titularPodeSerOutro = (n: Nec | null) => !n?.semSocios || ehAdv(n)
// 16/11/2026 (usuário): proprietário do imóvel sai de todos; inscrição imobiliária, e-mail e telefone obrigatórios
const SEM_PROPRIETARIO = ['emp_proprietario_nome', 'emp_proprietario_cpf']
const OBRIGATORIOS_EMP = ['emp_inscricao_imobiliaria', 'emp_email', 'emp_telefone']

// Anexo simples (comprovante de endereço): só guarda o arquivo, não lê dados
function ArquivoUpload({ titulo, info, enviando, onFile, dica, opcional }: { titulo: string; info: string | null; enviando: boolean; onFile: (f: File) => void; dica: string; opcional?: boolean }) {
  return (
    <div className="sm:col-span-2 rounded-xl p-3" style={{ background: info ? '#f0fdf4' : '#fff7f0', border: `1px dashed ${info ? '#86efac' : '#f6b37f'}` }}>
      <p className="text-xs font-bold mb-1" style={{ color: MARINHO }}>{titulo} {opcional ? <span className="font-normal" style={{ color: '#64748b' }}>(opcional)</span> : <span style={{ color: '#dc2626' }}>*</span>}</p>
      <p className="text-[11px] mb-2" style={{ color: '#64748b' }}>{dica}</p>
      <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg text-xs font-bold cursor-pointer" style={{ background: info ? '#16a34a' : LARANJA, color: '#fff' }}>
        {enviando ? <Loader2 size={14} className="animate-spin" /> : info ? <Check size={14} /> : <Upload size={14} />}
        {enviando ? 'Enviando…' : info ? 'Enviado — trocar' : 'Anexar arquivo'}
        <input type="file" accept="image/*,application/pdf" className="hidden" disabled={enviando}
          onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      </label>
      {info && <p className="text-[11px] mt-1.5" style={{ color: '#64748b' }}>{info}</p>}
    </div>
  )
}

function makeCEPFill(setter: (k: string, v: unknown) => void, prefix: string) {
  return (data: CEPData) => {
    setter(`${prefix}endereco`, data.logradouro)
    setter(`${prefix}bairro`, data.bairro)
    setter(`${prefix}cidade_estado`, `${data.localidade}/${data.uf}`)
  }
}

// IMPORTANTE: definir fora do componente — se ficar dentro do render, o React
// remonta a subárvore a cada tecla e o input perde o foco após 1 caractere.
// 16/11/2026 (usuário: "está muito preto"): visual do Obrigô da Nauta — fundo claro, cartões brancos, marinho e laranja
const MARINHO = '#0e2240', LARANJA = '#F47920'
// fora do componente (senão remonta a cada tecla e o campo perde o foco). .sys-theme = tema claro das telas internas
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

// 09/11/2026 (usuário): o que está na CNH não é pedido — o cliente anexa a CNH (obrigatória) e os dados saem dela
const CNH_CLI: Record<string, string> = { cli_rg: 'rg', cli_cpf: 'cpf', cli_nascimento: 'nascimento', cli_nome_pai: 'pai', cli_nome_mae: 'mae' }
const CNH_SOC: Record<string, string> = { rg: 'rg', cpf: 'cpf', nascimento: 'nascimento', nome_pai: 'pai', nome_mae: 'mae' }
type CnhInfo = { nome: string; lida: boolean }

function CnhUpload({ titulo, info, enviando, onFile, dica }: { titulo: string; info: CnhInfo | null; enviando: boolean; onFile: (f: File) => void; dica?: string }) {
  return (
    <div className="sm:col-span-2 rounded-xl p-3" style={{ background: info ? '#f0fdf4' : '#fff7f0', border: `1px dashed ${info ? '#86efac' : '#f6b37f'}` }}>
      <p className="text-xs font-bold mb-1" style={{ color: MARINHO }}>{titulo} <span style={{ color: '#dc2626' }}>*</span></p>
      <p className="text-[11px] mb-2" style={{ color: '#64748b' }}>{dica ??'Foto nítida (frente e verso, aberta) ou PDF da CNH digital. RG, CPF, nascimento e filiação saem dela — não precisa digitar.'}</p>
      <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg text-xs font-bold cursor-pointer" style={{ background: info ? '#16a34a' : LARANJA, color: '#fff' }}>
        {enviando ? <Loader2 size={14} className="animate-spin" /> : info ? <Check size={14} /> : <Upload size={14} />}
        {enviando ? 'Enviando…' : info ? 'Documento enviado — trocar' : 'Anexar documento'}
        <input type="file" accept="image/*,application/pdf" className="hidden" disabled={enviando}
          onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      </label>
      {info && <p className="text-[11px] text-gray-400 mt-1.5">{info.nome}{info.lida ? ' · dados lidos da CNH ✓' : ' · nossa equipe confere os dados'}</p>}
    </div>
  )
}

// Ficha de cadastro preenchida pelo próprio cliente (sem login). `api` = rota que devolve (GET)
// e recebe (POST) os dados: link do cliente do onboarding ou link avulso.
export default function FichaPublica({ api }: { api: string }) {
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [enviado, setEnviado] = useState(false)
  const [saving, setSaving] = useState(false)

  const [cli, setCli] = useState<Obj>({})
  const [emp, setEmp] = useState<Obj>({ emp_usa_glp: false })
  const [socios, setSocios] = useState<Obj[]>([{}, {}, {}])
  const [s2, setS2] = useState(false)
  const [s3, setS3] = useState(false)
  const [senhaGov, setSenhaGov] = useState('')
  const [nec, setNec] = useState<Nec | null>(null)
  const [cnh, setCnh] = useState<Record<number, CnhInfo | null>>({})
  const [cnhEnv, setCnhEnv] = useState<number | null>(null)
  const [cnhUrls, setCnhUrls] = useState<string[]>([])
  const [socio1Outro, setSocio1Outro] = useState(false)
  const [cnpjAviso, setCnpjAviso] = useState(false)
  const [cnpjPerguntado, setCnpjPerguntado] = useState('')
  const [comp, setComp] = useState<string | null>(null)        // comprovante de endereço (MEI): nome do arquivo
  const [compUrls, setCompUrls] = useState<string[]>([])
  const [compEnv, setCompEnv] = useState(false)
  const [oab, setOab] = useState({ numero: '', seccional: '', data: '', emDia: '', associado: '', qual: '' })  // 16/11/2026: sociedade de advocacia
  const [numEnd, setNumEnd] = useState('')          // 16/11/2026: número do endereço da empresa (MEI) — gravado junto do endereço "Rua X, 123"

  useEffect(() => {
    fetch(api).then(async r => {
      if (!r.ok) { setErro('Link inválido ou expirado.'); setLoading(false); return }
      const d = await r.json()
      const c: Obj = {}, e: Obj = {}
      Object.entries(d).forEach(([k, v]) => { if (k.startsWith('cli_')) c[k] = v; if (k.startsWith('emp_')) e[k] = v })
      const mN = String(e.emp_endereco ?? '').match(/^(.*?),\s*(\d+[A-Za-z]?)\s*$/)
      if (mN) { e.emp_endereco = mN[1]; setNumEnd(mN[2]) }
      setCli(c); setEmp({ emp_usa_glp: false, ...e })
      const ss = (d.socios as Obj[]) || []
      setSocios([0, 1, 2].map(i => ss[i] ?? {}))
      if (ss[1]?.nome_completo || ss[1]?.cpf) setS2(true)
      if (ss[2]?.nome_completo || ss[2]?.cpf) setS3(true)
      setNec(necDe(d.necessidade))
      if (d.oab_info && typeof d.oab_info === 'object') setOab(o => ({ ...o, ...(d.oab_info as Record<string, string>) }))
      setLoading(false)
    }).catch(() => { setErro('Erro ao carregar o cadastro.'); setLoading(false) })
  }, [api])

  const setCliK = (k: string, v: unknown) => setCli(s => ({ ...s, [k]: v }))
  const setEmpK = (k: string, v: unknown) => setEmp(s => ({ ...s, [k]: v }))
  const setSocioK = (i: number, k: string, v: unknown) => setSocios(s => s.map((x, j) => j === i ? { ...x, [k]: v } : x))

  // quem: 0 = titular ("Seus dados"); 1..3 = sócio N
  async function enviarCnh(quem: number, f: File) {
    setCnhEnv(quem)
    try {
      const fd = new FormData(); fd.append('file', f); fd.append('quem', quem === 0 ? 'Titular' : `Sócio ${quem}`)
      const r = await fetch(`${api}/cnh`, { method: 'POST', body: fd })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { alert(j.error || 'Erro ao enviar a CNH.'); return }
      if (j.url) setCnhUrls(u => [...u, j.url])
      const d = (j.dados || {}) as Record<string, string>
      const preenche = (o: Obj, mapa: Record<string, string>, nomeK: string) => {
        const n = { ...o }
        for (const [k, dk] of Object.entries(mapa)) if (d[dk] && !String(n[k] ?? '').trim()) n[k] = d[dk]
        if (d.nome && !String(n[nomeK] ?? '').trim()) n[nomeK] = d.nome
        return n
      }
      if (quem === 0) setCli(c => preenche(c, CNH_CLI, 'cli_nome_completo'))
      else setSocios(ss => ss.map((x, i) => i === quem - 1 ? preenche(x, CNH_SOC, 'nome_completo') : x))
      setCnh(c => ({ ...c, [quem]: { nome: f.name, lida: !!j.dados } }))
    } catch { alert('Erro ao enviar a CNH. Tente de novo.') }
    finally { setCnhEnv(null) }
  }

  // Comprovante de endereço (MEI): mesmo envio de arquivo da CNH, sem ler dados
  async function enviarComprovante(f: File) {
    setCompEnv(true)
    try {
      const fd = new FormData(); fd.append('file', f); fd.append('quem', 'Comprovante de endereço')
      const r = await fetch(`${api}/cnh`, { method: 'POST', body: fd })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { alert(j.error || 'Erro ao enviar o comprovante.'); return }
      if (j.url) setCompUrls(u => [...u, j.url])
      setComp(f.name)
    } catch { alert('Erro ao enviar o comprovante. Tente de novo.') }
    finally { setCompEnv(false) }
  }

  // CNPJ digitado (fora abertura): oferece preencher sozinho pelo cartão CNPJ da Receita
  async function onEmpChange(k: string, v: unknown) {
    setEmpK(k, v)
    if (k !== 'emp_cnpj' || !nec || /abrir/i.test(nec.v)) return
    const dig = String(v ?? '').replace(/\D/g, '')
    if (dig.length !== 14 || dig === cnpjPerguntado) return
    setCnpjPerguntado(dig)
    if (!window.confirm('Quer preencher os dados da empresa automaticamente, com as informações do cartão CNPJ (Receita Federal)?')) return
    const c = await fetch(`/api/cnpj/${dig}`).then(r => r.ok ? r.json() : null).catch(() => null)
    if (!c) { alert('Não consegui consultar esse CNPJ agora. Preencha manualmente, por favor.'); return }
    setEmp(e => ({ ...e,
      emp_nome: c.razao_social || e.emp_nome, emp_fantasia: c.nome_fantasia || e.emp_fantasia,
      emp_cep: c.cep || e.emp_cep, emp_endereco: [c.logradouro, c.numero].filter(Boolean).join(', ') || e.emp_endereco,
      emp_bairro: c.bairro || e.emp_bairro, emp_cidade_estado: c.municipio ? `${c.municipio}/${c.uf}` : e.emp_cidade_estado,
      emp_telefone: c.telefone ? maskPhone(c.telefone) : e.emp_telefone, emp_email: e.emp_email || c.email || '', emp_atividade: c.atividade || e.emp_atividade }))
    setCnpjAviso(true)
  }

  async function enviar() {
    if (!nec) return
    if (ehAdv(nec)) {
      const falta = [!oab.numero.trim() && 'o nº de inscrição na OAB', oab.seccional.trim().length !== 2 && 'a seccional da OAB (UF)',
        !oab.emDia && 'se está em dia com a OAB', !oab.associado && 'se é associado a escritório de contabilidade',
        oab.associado === 'Sim' && !oab.qual.trim() && 'qual escritório de contabilidade'].filter(Boolean)
      if (falta.length) { alert(`Falta: ${falta.join(', ')}.`); return }
    }
    if (ehMei(nec)) {
      const falta = [!cnh[0] && 'anexar o documento com foto', !String(cli.cli_nome_completo ?? '').trim() && 'o nome completo',
        !String(emp.emp_endereco ?? '').trim() && 'o endereço da empresa', !numEnd.trim() && 'o número do endereço', !String(emp.emp_atividade ?? '').trim() && 'as atividades que vai prestar', !String(emp.emp_capital_social ?? '').trim() && 'o capital social', !String(emp.emp_telefone ?? '').trim() && 'o telefone', !String(emp.emp_email ?? '').trim() && 'o e-mail',
        !String(emp.emp_cep ?? '').trim() && 'o CEP da empresa', !String(emp.emp_bairro ?? '').trim() && 'o bairro da empresa',
        !String(emp.emp_cidade_estado ?? '').split('/').join('').trim() && 'a cidade da empresa', !senhaGov.trim() && 'a senha do gov.br'].filter(Boolean)  // comprovante de endereço é opcional (16/11/2026)
      if (falta.length) { alert(`Falta: ${falta.join(', ')}.`); return }
    }
    const outro1 = titularPodeSerOutro(nec) && socio1Outro
    // 16/11/2026: inscrição imobiliária, e-mail e telefone obrigatórios (formulário completo)
    if (!ehMei(nec)) {
      const nomes: Record<string, string> = { emp_inscricao_imobiliaria: 'a inscrição imobiliária', emp_email: 'o e-mail', emp_telefone: 'o telefone' }
      const falta = OBRIGATORIOS_EMP.filter(k => !nec.esconde.includes(k) && !String(emp[k] ?? '').trim()).map(k => nomes[k])
      if (falta.length) { alert(`Falta: ${falta.join(', ')}.`); return }
    }
    const faltaCnh = [!cnh[0] && (ehMei(nec) ? 'o documento com foto' : 'a sua CNH'), outro1 && !cnh[1] && (nec.semSocios ? 'a CNH do titular' : 'a CNH do Sócio 1'), !nec.semSocios && s2 && !cnh[2] && 'a CNH do Sócio 2', !nec.semSocios && s3 && !cnh[3] && 'a CNH do Sócio 3'].filter(Boolean)
    if (faltaCnh.length) { alert(`Falta anexar ${faltaCnh.join(', ')}.`); return }
    setSaving(true)
    const ativos = [true, !nec.semSocios && s2, !nec.semSocios && s3]
    const sociosOut = socios.map((s, i) => ativos[i] ? s : {})
    if (nec.semSocios && outro1) sociosOut[0] = { ...sociosOut[0], participacao: 100 }  // titular único (advogado) = 100%
    if (!outro1) {
      // sócio 1 = quem está preenchendo: dados pessoais vêm de "Seus dados" (e da CNH dele)
      const b: Obj = { ...sociosOut[0], nome_completo: cli.cli_nome_completo }
      for (const [ck, sk] of [['cli_rg', 'rg'], ['cli_cpf', 'cpf'], ['cli_nascimento', 'nascimento'], ['cli_nome_pai', 'nome_pai'], ['cli_nome_mae', 'nome_mae'], ['cli_estado_civil', 'estado_civil'], ['cli_recibo_irpf', 'recibo_irpf'], ['cli_titulo_eleitor', 'titulo_eleitor']])
        if (cli[ck]) b[sk] = cli[ck]
      if (nec.semSocios) b.participacao = 100
      sociosOut[0] = b
    }
    const r = await fetch(api, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...cli, ...emp, ...(numEnd.trim() && String(emp.emp_endereco ?? '').trim() ? { emp_endereco: `${String(emp.emp_endereco).trim()}, ${numEnd.trim()}` } : {}), ...(nec ? Object.fromEntries(nec.esconde.map(k => [k, emp[k] ?? null])) : {}), socios: sociosOut, senha_gov: senhaGov, necessidade: nec?.v ?? null, ...(cnhUrls.length ? { cli_cnh_arquivos: cnhUrls } : {}), ...(compUrls.length ? { cli_comprovante_arquivos: compUrls } : {}), ...(ehAdv(nec) ? { oab_info: oab } : {}) }),
    })
    setSaving(false)
    if (r.ok) setEnviado(true)
    else alert('Erro ao enviar. Tente novamente.')
  }

  // 16/11/2026: telas no visual do Obrigô da Nauta (claro). .sys-theme = mesmo tema das telas internas (campos claros)
  if (loading) return <Pagina><div className="min-h-screen flex items-center justify-center"><Loader2 size={28} className="animate-spin" style={{ color: LARANJA }} /></div></Pagina>

  if (erro) return (
    <Pagina><div className="min-h-screen flex items-center justify-center p-6">
      <div className="text-center"><AlertCircle size={32} className="mx-auto mb-3" style={{ color: '#dc2626' }} /><p style={{ color: MARINHO }}>{erro}</p></div>
    </div></Pagina>
  )

  if (enviado) return (
    <Pagina><div className="min-h-screen flex items-center justify-center p-6">
      <div className="text-center max-w-sm rounded-2xl bg-white p-8" style={{ border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(15,23,42,0.08)' }}>
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: '#dcfce7' }}><Check size={26} style={{ color: '#16a34a' }} /></div>
        <h1 className="text-xl font-bold mb-2" style={{ color: MARINHO }}>Cadastro enviado!</h1>
        <p className="text-sm" style={{ color: '#64748b' }}>Obrigado. A Nauta Contabilidade recebeu seus dados.</p>
      </div>
    </div></Pagina>
  )

  const BOTAO_ENVIAR = (
    <button onClick={enviar} disabled={saving}
      className="w-full h-12 font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 mt-2 transition hover:brightness-95"
      style={{ background: LARANJA, color: '#fff', boxShadow: '0 4px 12px rgba(244,121,32,0.35)' }}>
      {saving ? <Loader2 size={18} className="animate-spin" /> : 'Enviar cadastro'}
    </button>
  )

  return (
    <Pagina>
      <div className="px-4 pt-8 pb-16" style={{ background: MARINHO }}>
        <div className="max-w-2xl mx-auto flex flex-col items-center">
          <Image src="/logo-branca.png" alt="Nauta" width={150} height={45} className="h-10 w-auto object-contain mb-3" priority />
          <h1 className="text-xl font-bold text-center" style={{ color: '#fff' }}>Ficha de cadastro</h1>
          <p className="text-sm text-center mt-1" style={{ color: '#aebed6' }}>Preencha seus dados abaixo. Leva poucos minutos.</p>
          {/* 16/11/2026: o serviço vem do link (a equipe escolhe) — o cliente só vê, não troca */}
          {nec && nec.v !== 'Outro' && (
            <span className="mt-3 rounded-full px-4 py-1 text-sm font-semibold" style={{ background: LARANJA, color: '#fff' }}>{nec.titulo}</span>
          )}
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 -mt-10 pb-10">

        {/* 16/11/2026 (usuário): Abrir MEI — primeiro os documentos do empresário, depois o cadastro da empresa */}
        {ehMei(nec) && <>
        <Secao titulo="Documentos do empresário" subtitulo="Anexe primeiro: os dados pessoais saem do documento.">
          <div className="grid sm:grid-cols-2 gap-3">
            <CnhUpload titulo="Documento com foto (CNH ou RG)" info={cnh[0] ?? null} enviando={cnhEnv === 0} onFile={f => enviarCnh(0, f)}
              dica="Foto nítida (frente e verso) ou PDF do documento. CPF e demais dados saem dele — não precisa digitar." />
            <ArquivoUpload titulo="Comprovante de endereço do empresário" opcional info={comp} enviando={compEnv} onFile={enviarComprovante}
              dica="Conta de luz, água, telefone ou internet recente (foto ou PDF)." />
            <div className="sm:col-span-2">
              <SmartField label="Nome completo do empresário *" type="nome" value={(cli.cli_nome_completo as string) || ''} onChange={v => setCliK('cli_nome_completo', v)} />
            </div>
          </div>
        </Secao>
        <Secao titulo="Cadastro da empresa" subtitulo="Dados do MEI que vamos abrir.">
          <p className="text-xs font-bold mb-2" style={{ color: MARINHO }}>Endereço da empresa</p>
          <div className="grid sm:grid-cols-2 gap-3 mb-5">
            {EMP_FIELDS.filter(([k]) => ['emp_cep', 'emp_endereco', 'emp_bairro', 'emp_cidade_estado'].includes(k)).map(([k, label, type]) => (
              <Fragment key={k}>
              <SmartField label={label + ' *'} type={type} value={(emp[k] as string) || ''} onChange={v => setEmpK(k, v)}
                onCEPFill={type === 'cep' ? makeCEPFill(setEmpK, 'emp_') : undefined} />
              {k === 'emp_endereco' && <SmartField label="Número *" type="text" value={numEnd} onChange={v => setNumEnd(String(v ?? ''))} />}
              </Fragment>
            ))}
          </div>
          <label className="block text-xs font-bold mb-1.5" style={{ color: MARINHO }}>Atividades que vai prestar <span style={{ color: '#dc2626' }}>*</span></label>
          <textarea value={(emp.emp_atividade as string) || ''} onChange={e => setEmpK('emp_atividade', e.target.value)} rows={3}
            placeholder="Ex.: manicure e pedicure; venda de cosméticos; design de sobrancelhas"
            className="w-full rounded-lg p-3 text-sm outline-none mb-4"
            style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#1e293b' }} />
          <div className="grid sm:grid-cols-2 gap-3">
            <SmartField label="Capital social (R$) *" type="dinheiro" value={(emp.emp_capital_social as string) || ''} onChange={v => setEmpK('emp_capital_social', v)} />
            <SmartField label="Telefone *" type="phone" value={(emp.emp_telefone as string) || ''} onChange={v => setEmpK('emp_telefone', v)} />
            <div className="sm:col-span-2">
              <SmartField label="E-mail *" type="text" value={(emp.emp_email as string) || ''} onChange={v => setEmpK('emp_email', v)} />
            </div>
          </div>
        </Secao>
        <Secao titulo="Acesso gov.br" subtitulo="Guardada com segurança — só a coordenação do escritório vê. Não aparece no cadastro.">
          <SmartField label="Senha do gov.br *" type="text" value={senhaGov} onChange={v => setSenhaGov(v as string)} />
        </Secao>
        {BOTAO_ENVIAR}
        </>}

        {nec && !ehMei(nec) && <>
        <Secao titulo="Seus dados">
          <div className="grid sm:grid-cols-2 gap-3">
            <CnhUpload titulo="Sua CNH (carteira de motorista)" info={cnh[0] ?? null} enviando={cnhEnv === 0} onFile={f => enviarCnh(0, f)} />
            {/* 16/11/2026 (usuário): título de eleitor some quando já tem o nº do recibo do IRPF */}
            {CLI_FIELDS.filter(([k]) => !(k in CNH_CLI) && !(k === 'cli_titulo_eleitor' && String(cli.cli_recibo_irpf ?? '').trim())).map(([k, label, type]) => (
              <SmartField key={k} label={label} type={type}
                value={(cli[k] as string) || ''}
                onChange={v => setCliK(k, v)}
                onCEPFill={type === 'cep' ? makeCEPFill(setCliK, 'cli_') : undefined}
              />
            ))}
          </div>
        </Secao>

        <Secao titulo={nec.empTitulo ?? 'Dados da empresa'}>
          {cnpjAviso && (
            <p className="text-xs mb-3 rounded-lg p-2.5" style={{ background: 'rgba(251,191,36,0.1)', color: '#fbbf24', border: '1px solid rgba(251,191,36,0.3)' }}>
              Preenchemos com os dados do cartão CNPJ (Receita Federal). Confira e atualize manualmente o que tiver mudado.
            </p>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            {/* 16/11/2026 (usuário): sem proprietário do imóvel (nome/CPF) em nenhum serviço; inscrição imobiliária, e-mail e telefone obrigatórios */}
            {EMP_FIELDS.filter(([k]) => !nec.esconde.includes(k) && !SEM_PROPRIETARIO.includes(k)).map(([k, label, type]) => (
              <SmartField key={k} label={(nec.rotulos?.[k] ?? label) + (OBRIGATORIOS_EMP.includes(k) ? ' *' : '')} type={type}
                value={(emp[k] as string) || ''}
                onChange={v => onEmpChange(k, v)}
                onCEPFill={type === 'cep' ? makeCEPFill(setEmpK, 'emp_') : undefined}
              />
            ))}
            {/* 16/11/2026 (usuário): pergunta "Usa gás GLP?" retirada */}
          </div>
        </Secao>

        <Secao titulo={nec.semSocios ? (ehMei(nec) ? 'Titular do MEI' : 'Titular (advogado)') : 'Sócio 1'}>
          {/* 16/11/2026 (usuário): no Titular (advogado) também dá para marcar que é a pessoa já listada acima */}
          {titularPodeSerOutro(nec) && (
            <label className="flex items-center gap-2 mb-3 cursor-pointer"><input type="checkbox" checked={!socio1Outro} onChange={e => setSocio1Outro(!e.target.checked)} className="w-4 h-4 accent-[#F47920]" /><span className="text-sm text-gray-300">{nec.semSocios ? 'Eu sou o titular (meus dados acima)' : 'Eu sou o sócio 1 (meus dados acima)'}</span></label>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            {socio1Outro && titularPodeSerOutro(nec) && <CnhUpload titulo={nec.semSocios ? 'CNH do titular' : 'CNH do Sócio 1'} info={cnh[1] ?? null} enviando={cnhEnv === 1} onFile={f => enviarCnh(1, f)} />}
            {SOCIO_FIELDS.filter(([k]) => !(k in CNH_SOC) && ((socio1Outro && titularPodeSerOutro(nec)) || !['nome_completo', 'estado_civil', 'recibo_irpf', 'titulo_eleitor', 'senha_gov'].includes(k)) && !(nec.semSocios && k === 'participacao') && !(k === 'titulo_eleitor' && String(socios[0]?.recibo_irpf ?? '').trim())).map(([k, label, type]) => (
              <SmartField key={k} label={label} type={type}
                value={(socios[0]?.[k] as string) || ''}
                onChange={v => setSocioK(0, k, v)}
              />
            ))}
          </div>
        </Secao>

        {!nec.semSocios && <>
        <label className="flex items-center gap-2 mb-4 cursor-pointer"><input type="checkbox" checked={s2} onChange={e => setS2(e.target.checked)} className="w-4 h-4 accent-[#F47920]" /><span className="text-sm text-gray-300">Adicionar Sócio 2</span></label>
        {s2 && <Secao titulo="Sócio 2"><div className="grid sm:grid-cols-2 gap-3"><CnhUpload titulo="CNH do Sócio 2" info={cnh[2] ?? null} enviando={cnhEnv === 2} onFile={f => enviarCnh(2, f)} />{SOCIO_FIELDS.filter(([k]) => !(k in CNH_SOC) && !(k === 'titulo_eleitor' && String(socios[1]?.recibo_irpf ?? '').trim())).map(([k, label, type]) => <SmartField key={k} label={label} type={type} value={(socios[1]?.[k] as string) || ''} onChange={v => setSocioK(1, k, v)} />)}</div></Secao>}

        <label className="flex items-center gap-2 mb-4 cursor-pointer"><input type="checkbox" checked={s3} onChange={e => setS3(e.target.checked)} className="w-4 h-4 accent-[#F47920]" /><span className="text-sm text-gray-300">Adicionar Sócio 3</span></label>
        {s3 && <Secao titulo="Sócio 3"><div className="grid sm:grid-cols-2 gap-3"><CnhUpload titulo="CNH do Sócio 3" info={cnh[3] ?? null} enviando={cnhEnv === 3} onFile={f => enviarCnh(3, f)} />{SOCIO_FIELDS.filter(([k]) => !(k in CNH_SOC) && !(k === 'titulo_eleitor' && String(socios[2]?.recibo_irpf ?? '').trim())).map(([k, label, type]) => <SmartField key={k} label={label} type={type} value={(socios[2]?.[k] as string) || ''} onChange={v => setSocioK(2, k, v)} />)}</div></Secao>}
        </>}

        {/* 16/11/2026 (usuário): sociedade unipessoal de advocacia — dados da OAB + 2 perguntas (vão como anotação do cliente) */}
        {ehAdv(nec) && (
          <Secao titulo="Dados da OAB" subtitulo="Inscrição do advogado titular da sociedade.">
            <div className="grid sm:grid-cols-2 gap-3">
              <SmartField label="Nº de inscrição na OAB *" type="text" value={oab.numero} onChange={v => setOab(o => ({ ...o, numero: String(v ?? '') }))} />
              <SmartField label="Seccional (UF) *" type="text" value={oab.seccional} onChange={v => setOab(o => ({ ...o, seccional: String(v ?? '').toUpperCase().slice(0, 2) }))} />
              <SmartField label="Data de inscrição na OAB" type="date" value={oab.data} onChange={v => setOab(o => ({ ...o, data: String(v ?? '') }))} />
            </div>
            {([
              ['emDia', 'Está em dia com a anuidade da OAB e todas as suas obrigações? *'],
              ['associado', 'É associado a algum escritório de contabilidade? *'],
            ] as const).map(([k, pergunta]) => (
              <div key={k} className="mt-4">
                <p className="text-xs font-bold mb-1.5" style={{ color: MARINHO }}>{pergunta}</p>
                <div className="flex gap-2">
                  {['Sim', 'Não'].map(op => (
                    <button key={op} type="button" onClick={() => setOab(o => ({ ...o, [k]: op }))} className="flex-1 h-10 rounded-lg text-sm font-bold"
                      style={{ background: oab[k] === op ? LARANJA : '#fff', color: oab[k] === op ? '#fff' : '#475569', border: '1px solid #cbd5e1' }}>{op}</button>
                  ))}
                </div>
              </div>
            ))}
            {oab.associado === 'Sim' && (
              <div className="mt-3">
                <SmartField label="Qual escritório de contabilidade? *" type="text" value={oab.qual} onChange={v => setOab(o => ({ ...o, qual: String(v ?? '') }))} />
              </div>
            )}
          </Secao>
        )}

        <Secao titulo="Acesso gov.br" subtitulo="Guardada com segurança — só a coordenação do escritório vê. Não aparece no cadastro.">
          <SmartField label="Senha do gov.br" type="text"
            value={senhaGov} onChange={v => setSenhaGov(v as string)} />
        </Secao>

        {BOTAO_ENVIAR}
        </>}
      </div>
    </Pagina>
  )
}
