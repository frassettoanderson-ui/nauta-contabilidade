// CNH enviada pelo próprio cliente no link de cadastro (09/11/2026, pedido do usuário: "retire todas as informações que
// poderemos encontrar na carteira de habilitação, pro cliente não precisar preencher, e torne obrigatório acrescentá-la").
// Guarda o arquivo na pasta privada e, SE houver OPENROUTER_API_KEY no .env, lê nome/RG/CPF/nascimento/filiação da foto.
// Sem a chave (ou se a leitura falhar) o arquivo fica salvo e a equipe transcreve os dados.
import { writeFile, mkdir, readFile, rm, mkdtemp } from 'fs/promises'
import os from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'
import path from 'path'

const DIR = path.join(process.cwd(), 'uploads-private')
const TIPOS = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/i
export const CNH_MAX = 12 * 1024 * 1024

export interface DadosCnh { nome?: string; rg?: string; cpf?: string; nascimento?: string; pai?: string; mae?: string }

export async function salvarCnh(file: File): Promise<{ url: string; nome: string; buffer: Buffer; mime: string }> {
  if (!TIPOS.test(file.type || '')) throw new Error('Envie foto (JPG/PNG) ou PDF da CNH.')
  if (file.size > CNH_MAX) throw new Error('Arquivo muito grande (máx. 12 MB).')
  const buffer = Buffer.from(await file.arrayBuffer())
  const ext = (file.name.split('.').pop() || 'bin').replace(/[^a-zA-Z0-9]/g, '').slice(0, 5)
  const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`
  await mkdir(DIR, { recursive: true })
  await writeFile(path.join(DIR, filename), buffer)
  return { url: `/api/sistema/arquivo/${filename}`, nome: file.name, buffer, mime: file.type }
}

const so = (v: unknown) => String(v ?? '').trim()
// 16/11/2026: CNH digital chega muito em PDF — vira imagem (1ª página, pdftoppm da VPS) antes de ler
async function pdfParaPng(buffer: Buffer): Promise<Buffer | null> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cnh-'))
  try {
    await writeFile(path.join(dir, 'doc.pdf'), buffer)
    await promisify(execFile)('pdftoppm', ['-png', '-r', '170', '-f', '1', '-l', '1', '-singlefile', path.join(dir, 'doc.pdf'), path.join(dir, 'pag')], { timeout: 30000 })
    return await readFile(path.join(dir, 'pag.png'))
  } catch { return null } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}) }
}

// 16/11/2026: o servidor não tinha OPENROUTER_API_KEY (a leitura nunca rodou). Agora usa a OpenRouter se houver, senão o
// Gemini direto do Google (GEMINI_API_KEY — a mesma chave do Obrigô). Mesmo modelo, mesma pergunta.
const PERGUNTA = 'Este é um documento de identidade brasileiro (CNH ou RG). Responda SÓ um JSON com: nome (completo), rg (número do documento de identidade, só números/letras, sem órgão), cpf (000.000.000-00), nascimento (AAAA-MM-DD), pai, mae (filiação). Campo ilegível ou ausente = "". Se não for um documento de identidade, responda {"erro":"nao_cnh"}.'
async function perguntarIa(b64: string, mime: string): Promise<string | null> {
  const or = process.env.OPENROUTER_API_KEY, gm = process.env.GEMINI_API_KEY
  if (or) {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { Authorization: `Bearer ${or}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.CNH_MODELO || 'google/gemini-2.5-flash', temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: [{ type: 'text', text: PERGUNTA }, { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }] }] }),
      signal: AbortSignal.timeout(45000),
    })
    return r.ok ? ((await r.json())?.choices?.[0]?.message?.content ?? null) : null
  }
  if (gm) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.CNH_MODELO_GEMINI || 'gemini-2.5-flash'}:generateContent`, {
      method: 'POST', headers: { 'x-goog-api-key': gm, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: PERGUNTA }, { inline_data: { mime_type: mime, data: b64 } }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
      signal: AbortSignal.timeout(45000),
    })
    return r.ok ? ((await r.json())?.candidates?.[0]?.content?.parts?.[0]?.text ?? null) : null
  }
  return null
}

export async function lerCnh(buffer: Buffer, mime: string): Promise<DadosCnh | null> {
  if (!process.env.OPENROUTER_API_KEY && !process.env.GEMINI_API_KEY) return null
  if (/pdf/i.test(mime)) { const png = await pdfParaPng(buffer); if (!png) return null; buffer = png; mime = 'image/png' }
  if (!/^image\//i.test(mime)) return null
  try {
    const txt = await perguntarIa(buffer.toString('base64'), mime)
    if (!txt) return null
    const j = JSON.parse(String(txt).replace(/^```(json)?|```$/g, '').trim())
    if (j.erro) return null
    const d: DadosCnh = { nome: so(j.nome), rg: so(j.rg), cpf: so(j.cpf), nascimento: /^\d{4}-\d{2}-\d{2}$/.test(so(j.nascimento)) ? so(j.nascimento) : '', pai: so(j.pai), mae: so(j.mae) }
    return Object.values(d).some(Boolean) ? d : null
  } catch { return null }
}
