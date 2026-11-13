import { NextRequest, NextResponse } from 'next/server'
import { lerConfig, salvarConfig, situacaoAsaas, buscarServicos, emitirNota, rodada, listar, previa, descartar, lerCadastro, salvarCadastro } from '@/lib/nfse'

export const dynamic = 'force-dynamic'

// 13/11/2026: tela "Notas fiscais" do Obrigô (servidor do Obrigô → aqui, mesma VPS). Chave: X-Interno-Chave = SSO_GESTOROA_SECRET.
function autorizado(req: NextRequest) {
  const s = process.env.SSO_GESTOROA_SECRET
  return !!s && req.headers.get('x-interno-chave') === s
}

export async function GET(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json(null, { status: 401 })
  try { await rodada() } catch { /* lista mesmo assim */ }
  const [config, lista] = await Promise.all([lerConfig(), listar()])
  return NextResponse.json({ config, ...lista })
}

export async function POST(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json(null, { status: 401 })
  const b = await req.json().catch(() => ({}))
  try {
    switch (b.acao) {
      case 'situacao': return NextResponse.json(await situacaoAsaas())
      case 'servicos': return NextResponse.json(await buscarServicos(String(b.busca || '')))
      case 'config': return NextResponse.json(await salvarConfig(b.config || {}, String(b.usuario || '')))
      case 'emitir': return NextResponse.json(await emitirNota(String(b.paymentId || ''), 'manual'))
      // 13/11/2026 (usuário): botão "Emitir todas" — roda em segundo plano, uma de cada vez; a tela acompanha pela lista
      case 'emitir_todas': {
        const ids: string[] = Array.isArray(b.paymentIds) ? b.paymentIds.map(String).slice(0, 300) : []
        ;(async () => { for (const id of ids) { try { await emitirNota(id, 'manual') } catch { /* segue para a próxima */ } } })()
        return NextResponse.json({ iniciadas: ids.length })
      }
      case 'previa': return NextResponse.json(await previa(String(b.paymentId || '')))
      case 'descartar': return NextResponse.json(await descartar(String(b.paymentId || '')))
      case 'cadastro': return NextResponse.json(await lerCadastro(String(b.clienteId || '')))
      case 'cadastro_salvar': return NextResponse.json(await salvarCadastro(String(b.clienteId || ''), b.dados || {}))
      default: return NextResponse.json({ error: 'ação desconhecida' }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
}
