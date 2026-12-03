import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// 03/12/2026 (usuário: "deixa somente aqui para ativar e inativar"): ativar/inativar cliente é SÓ pelo botão
// da lista de Empresas do Obrigô (Inativar/Reativar). Esta rota antiga (Cancelar contrato / Reativar das telas
// de Clientes do ERP) não muda mais a situação. O Obrigô espelha a situação no ERP (nautaBridge).
export async function PATCH() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  return NextResponse.json({ error: 'Ativar/inativar cliente agora é só pela lista de Empresas do Obrigô (botão Inativar/Reativar).' }, { status: 403 })
}
