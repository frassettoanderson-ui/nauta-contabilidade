'use client'

export default function BotaoImprimir() {
  return (
    <button onClick={() => window.print()}
      style={{ background: '#F47920', color: '#fff', border: 0, borderRadius: 8, padding: '8px 20px', fontWeight: 700, cursor: 'pointer' }}>
      🖨️ Imprimir
    </button>
  )
}
