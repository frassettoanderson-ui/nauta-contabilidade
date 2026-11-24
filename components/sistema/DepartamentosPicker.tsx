'use client'

import { useEffect, useState } from 'react'

// 24/11/2026: departamentos das Acessórias (Obrigô) — agora definidos no cadastro de usuários do sistema
let cache: string[] | null = null
export function useDepartamentosAcessorias(): string[] {
  const [deps, setDeps] = useState<string[]>(cache ?? [])
  useEffect(() => {
    if (cache) return
    fetch('/api/sistema/usuarios/departamentos').then(r => (r.ok ? r.json() : [])).then((d: string[]) => {
      if (Array.isArray(d)) { cache = d; setDeps(d) }
    }).catch(() => undefined)
  }, [])
  return deps
}

export default function DepartamentosPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void; compacto?: boolean }) {
  const deps = useDepartamentosAcessorias()
  const toggle = (d: string) => onChange(value.includes(d) ? value.filter(x => x !== d) : [...value, d])
  if (!deps.length) return <p className="text-xs text-gray-500">Carregando departamentos...</p>
  return (
    <div className="flex flex-wrap gap-1.5">
      {deps.map(d => {
        const on = value.includes(d)
        return (
          <button key={d} type="button" onClick={() => toggle(d)}
            className="px-2.5 h-8 rounded-lg text-xs font-semibold transition-colors"
            style={on
              ? { background: 'color-mix(in srgb, var(--sys-accent) 18%, transparent)', border: '1px solid var(--sys-accent)', color: 'var(--sys-accent)' }
              : { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)', color: '#9ca3af' }}>
            {on ? '✓ ' : ''}{d}
          </button>
        )
      })}
    </div>
  )
}
