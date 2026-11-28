import crypto from 'crypto'

// 28/11/2026 (usuário: "a partir de 01/12, devem ir com a opção de pagamento recorrente"):
// link que vai na cobrança para o próprio cliente ativar o cartão de crédito recorrente.
// Token = lead (base64url) + assinatura HMAC — não dá para trocar o lead nem adivinhar o link.
const BASE = () => (process.env.CARTAO_LINK_BASE || 'https://www.atuancontabilidade.com.br').replace(/\/$/, '')
const SEGREDO = () => process.env.NEXTAUTH_SECRET || process.env.CRON_TOKEN || 'cartao'
const assinar = (leadId: string) => crypto.createHmac('sha256', SEGREDO()).update('cartao:' + leadId).digest('base64url').slice(0, 22)

export function tokenCartao(leadId: string) {
  return `${Buffer.from(leadId).toString('base64url')}.${assinar(leadId)}`
}

export function leadDoToken(token: string): string | null {
  const [b, sig] = String(token || '').split('.')
  if (!b || !sig) return null
  let leadId = ''
  try { leadId = Buffer.from(b, 'base64url').toString('utf8') } catch { return null }
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return null
  const ok = assinar(leadId)
  return ok.length === sig.length && crypto.timingSafeEqual(Buffer.from(ok), Buffer.from(sig)) ? leadId : null
}

export const linkCartao = (leadId: string) => `${BASE()}/cartao/${tokenCartao(leadId)}`
