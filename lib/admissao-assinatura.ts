import { criarLinkAssinatura } from './autentique'
import { renderHtmlToPdf } from './html-pdf'
import { ADM_FUNCIONARIO, ADM_PERGUNTAS, ADM_RESERVADO, ADM_FILHO, type CampoAdm } from './admissao-campos'

// 03/12/2026 (usuário: "é possível criar um sistema de envio de código para o celular, para ter uma assinatura digital?" →
// Autentique, só o empregador assina): a ficha concluída vira PDF e vai para a Autentique com 1 signatário (quem assina pela
// empresa), entrega por LINK (o próprio formulário leva até a assinatura) e verificação por SMS no celular informado.
const ENDPOINT = 'https://api.autentique.com.br/v2/graphql'

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const dataBr = (v: unknown) => { const s = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : s }
const val = (d: Record<string, unknown>, c: CampoAdm) => {
  const s = c.tipo === 'data' ? dataBr(d[c.k]) : String(d[c.k] ?? '')
  return c.tipo === 'dinheiro' && s ? `R$ ${s}` : s
}
const rot = (l: string) => l.replace(/ \(ex\..*\)$/, '').replace(/ \(cidade\/UF\)$/, '').replace(/ É obrigatório\.$/, '')

// HTML só com tabelas (o wkhtmltopdf não entende grid/flex)
export function htmlFicha(d: Record<string, unknown>) {
  const M = '#0e2240', L = '#F47920', B = '#dfe5ee', C = '#64748b'
  const cel = (l: string, v: string, span = 1) =>
    `<td colspan="${span}" style="border:1px solid ${B};padding:5px 8px;vertical-align:top"><div style="font-size:8px;color:${C};text-transform:uppercase;font-weight:bold">${esc(l)}</div><div style="font-size:11px;font-weight:bold;margin-top:2px">${esc(v) || '—'}</div></td>`
  const grade = (cs: [string, string, boolean?][]) => {
    let h = '<table style="width:100%;border-collapse:collapse">', buf: string[] = []
    cs.forEach(([l, v, largo], i) => {
      const proxLargo = i === cs.length - 1 || !!cs[i + 1][2]
      if (largo || (!buf.length && proxLargo)) { if (buf.length) { h += `<tr>${buf.join('')}</tr>`; buf = [] } h += `<tr>${cel(l, v, 2)}</tr>` }
      else { buf.push(cel(l, v)); if (buf.length === 2) { h += `<tr>${buf.join('')}</tr>`; buf = [] } }
    })
    if (buf.length) h += `<tr>${buf.join('')}</tr>`
    return h + '</table>'
  }
  const g = (cs: CampoAdm[]) => cs.map(c => [rot(c.label), val(d, c), !!c.largo] as [string, string, boolean])
  let n = 0
  const sec = (t: string) => `<div style="margin:14px 0 6px;font-size:11px;font-weight:bold;color:${M};border-bottom:1px solid ${B};padding-bottom:3px"><span style="background:${L};color:#fff;padding:1px 6px;border-radius:3px;margin-right:6px">${++n}</span>${esc(t.toUpperCase())}</div>`
  const filhos = (Array.isArray(d.adm_filhos) ? d.adm_filhos : []) as Record<string, unknown>[]
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0">
  <table style="width:100%;border-collapse:collapse;background:${M}"><tr>
    <td style="padding:12px 16px"><img src="https://nautacontabilidade.com.br/logo-branca.png" style="height:28px"></td>
    <td style="padding:12px 16px;text-align:right;color:#fff;font-size:17px;font-weight:bold;letter-spacing:1px">FICHA ADMISSIONAL</td></tr></table>
  <div style="height:3px;background:${L}"></div>
  ${sec('Empregador')}${grade([['Empresa', String(d.adm_empresa ?? ''), true]])}
  ${sec('Dados do funcionário')}${grade(g(ADM_FUNCIONARIO))}
  ${sec('Filhos menores')}<div style="font-size:11px">Possui filhos menores? <b>${esc(d.adm_filhos_menores) || '—'}</b></div>
  ${filhos.length ? `<table style="width:100%;border-collapse:collapse;margin-top:4px"><tr>${ADM_FILHO.map(c => `<td style="border:1px solid ${B};background:#f1f5f9;padding:4px 6px;font-size:8px;color:${C};font-weight:bold;text-transform:uppercase">${esc(rot(c.label))}</td>`).join('')}</tr>${filhos.map(f => `<tr>${ADM_FILHO.map(c => `<td style="border:1px solid ${B};padding:4px 6px;font-size:11px;font-weight:bold">${esc(val(f, c)) || '—'}</td>`).join('')}</tr>`).join('')}</table>` : ''}
  ${sec('Outras informações')}<table style="width:100%;border-collapse:collapse">${ADM_PERGUNTAS.map(c => `<tr><td style="border:1px solid ${B};padding:5px 8px;font-size:11px">${esc(rot(c.label))}</td><td style="border:1px solid ${B};padding:5px 8px;font-size:11px;font-weight:bold;text-align:center;width:70px">${esc(d[c.k]) || '—'}</td></tr>`).join('')}</table>
  ${sec('Reservado à empresa')}${grade(g(ADM_RESERVADO))}
  <table style="width:100%;margin-top:50px"><tr><td style="width:25%"></td><td style="width:50%;border-top:1px solid ${M};text-align:center;padding-top:4px;font-size:11px;font-weight:bold;color:${M}">${esc(d.adm_resp_nome)}<div style="font-size:8px;color:${C};font-weight:normal">EMPREGADOR — ${esc(d.adm_empresa)}</div></td><td style="width:25%"></td></tr></table>
  <div style="margin-top:24px;font-size:8px;color:${C}">Assinatura eletrônica pela Autentique, com código enviado por SMS ao celular do empregador. Nauta Contabilidade · Departamento Pessoal.</div>
  </body></html>`
}

export async function enviarParaAssinatura(d: Record<string, unknown>) {
  const TOKEN = process.env.AUTENTIQUE_TOKEN!
  const cel = String(d.adm_resp_celular ?? '').replace(/\D/g, '')
  const fone = '+' + (cel.length <= 11 ? '55' + cel : cel)
  const pdf = await renderHtmlToPdf(htmlFicha(d))
  const nome = `Ficha admissional - ${String(d.adm_nome ?? 'funcionário')} - ${String(d.adm_empresa ?? '')}`.slice(0, 180)
  const mutation = `mutation CreateDocument($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!) {
    createDocument(document: $document, signers: $signers, file: $file) { id signatures { public_id name link { short_link } } } }`
  const operations = JSON.stringify({ query: mutation, variables: {
    document: { name: nome },
    signers: [{ name: String(d.adm_resp_nome ?? 'Empregador'), action: 'SIGN', delivery_method: 'DELIVERY_METHOD_LINK',
      security_verifications: [{ type: 'SMS', verify_phone: fone }] }],
    file: null,
  } })
  const form = new FormData()
  form.append('operations', operations)
  form.append('map', JSON.stringify({ '0': ['variables.file'] }))
  form.append('0', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), `${nome}.pdf`)
  const res = await fetch(ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: form, signal: AbortSignal.timeout(60000) })
  const json = JSON.parse(await res.text()) as { data?: { createDocument?: { id: string; signatures: { public_id: string; name: string; link?: { short_link?: string } }[] } }; errors?: { message: string }[] }
  if (json.errors?.length) throw new Error(json.errors[0].message)
  const doc = json.data!.createDocument!
  // a assinatura do empregador (a Autentique pode incluir o dono da conta — fica de fora)
  const sig = doc.signatures.find(s => s.name === String(d.adm_resp_nome ?? '')) ?? doc.signatures[doc.signatures.length - 1]
  const link = sig.link?.short_link || await criarLinkAssinatura(sig.public_id)
  return { doc_id: doc.id, assinatura_id: sig.public_id, link: link ?? null, enviado_em: new Date().toISOString() }
}
