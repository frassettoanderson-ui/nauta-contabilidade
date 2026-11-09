// Contrato automático (09/11/2026, pedido do usuário: "esse contrato já seja gerado automático quando preencher as
// informações, no comercial"). Chamado depois de salvar o cadastro do cliente ou os dados de negociação do lead:
// lead Fechado + cadastro pronto (isContratoPronto) + contratada Atuan → gera o PDF sozinho. Contrato ainda não
// enviado é refeito com os dados novos (o anterior fica "substituido"); enviado/assinado não é tocado.
// Nunca bloqueia o salvamento: qualquer falha só vai pro log.
import pool from './db'
import { getClienteByLead } from './clientes'
import { isContratoPronto } from './contratos'
import { contratadaDoLead } from './contratada'
import { pendenciasContratoAtuan } from './contrato-atuan-html'
import { gerarContrato, getContratoByLead } from './contrato-gen'

const rodando = new Set<string>()

export async function gerarContratoAutomatico(leadId: string): Promise<void> {
  if (!leadId || rodando.has(leadId)) return
  rodando.add(leadId)
  try {
    const lead = (await pool.query(`SELECT * FROM leads WHERE id = $1`, [leadId])).rows[0]
    if (!lead || lead.etapa !== 'fechado') return
    if ((await contratadaDoLead(lead)) !== 'atuan') return
    const cliente = await getClienteByLead(leadId)
    if (!cliente || !isContratoPronto(cliente as Record<string, unknown>, lead)) return
    if (pendenciasContratoAtuan(cliente as Record<string, unknown>, lead).length) return

    const atual = await getContratoByLead(leadId)
    if (atual && atual.status !== 'substituido') {
      // já foi para assinatura (ou assinado): não mexe; o comercial usa "Refazer" se precisar
      if (atual.status !== 'gerado' || atual.autentique_id) return
      await pool.query(`UPDATE contratos SET status = 'substituido' WHERE id = $1`, [atual.id])
    }
    await gerarContrato(leadId)
    console.log('[contrato-auto] contrato gerado', leadId)
  } catch (e) {
    console.error('[contrato-auto] falhou', leadId, e)
  } finally {
    rodando.delete(leadId)
  }
}
