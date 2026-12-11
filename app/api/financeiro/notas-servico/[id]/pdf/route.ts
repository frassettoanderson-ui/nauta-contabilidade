import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { empresaAtivaId } from '@/lib/tenant'
import { pdf, obter } from '@/lib/nfse-motor'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const empresaId = await empresaAtivaId()
  if (!empresaId) return NextResponse.json({ error: 'Sem empresa ativa' }, { status: 400 })
  const n = await obter(params.id, empresaId)
  const r = await pdf(params.id, empresaId)
  if (!r.pdf) return new NextResponse(r.erro || 'Não foi possível gerar o PDF.', { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  return new NextResponse(new Uint8Array(r.pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="NFS-e ${n?.numero || params.id}.pdf"` },
  })
}
