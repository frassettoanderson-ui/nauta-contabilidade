'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Pencil, Trash2, KeyRound, UserCog, RefreshCw, Building2, Check, X } from 'lucide-react'
import { listUsuariosFull, deleteUsuario, resetSenhaUsuario, type UsuarioFull } from '@/lib/api'
import EditUsuarioModal from '@/components/sistema/EditUsuarioModal'
import DepartamentosPicker from '@/components/sistema/DepartamentosPicker'

type UsuarioComDeps = UsuarioFull & { departamentos?: string[] | null; escritorios?: string[] | null }
// 25/11/2026 (usuário): liberar Nauta / Atuan (e MEIs, Vértice) para cada usuário
const ESCRITORIOS: [string, string][] = [['nauta', 'Nauta'], ['atuan', 'Atuan'], ['meis', 'MEIs'], ['vertice', 'Vértice']]

const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin', gerente: 'Gerente', comercial: 'Comercial',
  fiscal: 'Fiscal', pessoal: 'Pessoal', atendente: 'Atendente',
}

export default function ConsultarUsuariosPage() {
  const [users, setUsers] = useState<UsuarioComDeps[]>([])
  const [depsEdit, setDepsEdit] = useState<{ id: string; v: string[] } | null>(null)
  const [sincronizando, setSincronizando] = useState(false)
  const [escEdit, setEscEdit] = useState<{ id: string; v: string[] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<UsuarioFull | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    listUsuariosFull().then(setUsers).catch(() => setUsers([])).finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])

  async function handleReset(u: UsuarioFull) {
    if (!confirm(`Resetar a senha de "${u.username}" para 123456? Ele criará uma nova no próximo acesso.`)) return
    setBusyId(u.id)
    try { await resetSenhaUsuario(u.id); alert('Senha resetada para 123456.') }
    catch (e) { alert('Erro: ' + (e instanceof Error ? e.message : '')) }
    finally { setBusyId(null) }
  }

  // 24/11/2026: departamentos das Acessórias (Obrigô) ficam neste cadastro
  async function salvarDeps() {
    if (!depsEdit) return
    setBusyId(depsEdit.id)
    try {
      const r = await fetch(`/api/sistema/usuarios/${depsEdit.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ departamentos: depsEdit.v }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Erro ao salvar.')
      if (j.avisoObrigo) alert('Salvo aqui, mas as Acessórias não atualizaram agora: ' + j.avisoObrigo)
      setDepsEdit(null); load()
    } catch (e) { alert('Erro: ' + (e instanceof Error ? e.message : '')) }
    finally { setBusyId(null) }
  }
  async function salvarEsc() {
    if (!escEdit) return
    if (!escEdit.v.length) { alert('Deixe pelo menos um escritório liberado.'); return }
    setBusyId(escEdit.id)
    try {
      const r = await fetch(`/api/sistema/usuarios/${escEdit.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ escritorios: escEdit.v }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Erro ao salvar.')
      setEscEdit(null); load()
    } catch (e) { alert('Erro: ' + (e instanceof Error ? e.message : '')) }
    finally { setBusyId(null) }
  }
  async function sincronizar() {
    setSincronizando(true)
    try {
      const r = await fetch('/api/sistema/usuarios/departamentos', { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Falhou.')
      alert(`Acessórias atualizadas: ${j.criados ?? 0} criado(s), ${j.atualizados ?? 0} atualizado(s), ${j.desativados ?? 0} desativado(s).`)
    } catch (e) { alert('Erro ao sincronizar: ' + (e instanceof Error ? e.message : '')) }
    finally { setSincronizando(false) }
  }

  async function handleDelete(u: UsuarioFull) {
    if (!confirm(`Excluir o usuário "${u.username}"? Esta ação não pode ser desfeita.`)) return
    setBusyId(u.id)
    try { await deleteUsuario(u.id); load() }
    catch (e) { alert('Erro: ' + (e instanceof Error ? e.message : '')) }
    finally { setBusyId(null) }
  }

  return (
    <div className="p-6 lg:p-8 max-w-4xl">
      <h1 className="text-2xl font-black text-white mb-1 flex items-center gap-2" style={{ letterSpacing: '-0.02em' }}>
        <UserCog size={22} className="text-[color:var(--sys-accent)]" /> Usuários
      </h1>
      <div className="flex items-center justify-between gap-3 mb-6">
        <p className="text-gray-500 text-sm">Gerencie cargos, departamentos, permissões de menu e senhas. As Acessórias usam estes usuários e departamentos.</p>
        <button onClick={sincronizar} disabled={sincronizando} title="Reenviar usuários e departamentos para as Acessórias"
          className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold text-gray-300 disabled:opacity-50 shrink-0" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>
          <RefreshCw size={14} className={sincronizando ? 'animate-spin' : ''} /> Sincronizar com Acessórias
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[color:var(--sys-accent)]" /></div>
      ) : (
        <div className="rounded-2xl overflow-hidden" style={{ background: 'var(--sys-surface)', border: '1px solid var(--sys-border)' }}>
          {users.map((u, i) => (
            <div key={u.id} className="flex items-center justify-between gap-3 px-5 py-3.5"
              style={{ borderTop: i ? '1px solid var(--sys-surface-4)' : 'none' }}>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{u.username}</p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--sys-accent) 12%, transparent)', color: 'var(--sys-accent)' }}>
                    {ROLE_LABEL[u.role] ?? u.role}
                  </span>
                  {u.must_change_password && <span className="text-[11px] text-amber-400">senha pendente de troca</span>}
                  {(u.departamentos ?? []).map(d => (
                    <span key={d} className="text-[11px] px-2 py-0.5 rounded-full text-gray-300" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>{d}</span>
                  ))}
                  {!(u.departamentos ?? []).length && <span className="text-[11px] text-gray-600">sem departamento</span>}
                  <span className="text-[11px] text-gray-500 ml-1">Escritórios:</span>
                  {ESCRITORIOS.filter(([s]) => (u.escritorios ?? []).includes(s)).map(([s, n]) => (
                    <span key={s} className="text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--sys-accent) 12%, transparent)', color: 'var(--sys-accent)' }}>{n}</span>
                  ))}
                  {!(u.escritorios ?? []).length && <span className="text-[11px] text-red-400">nenhum (só abre a Atuan)</span>}
                </div>
                {escEdit?.id === u.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {[['nauta', 'Nauta'], ['atuan', 'Atuan'], ['meis', 'MEIs'], ['vertice', 'Vértice']].map(([s, n]) => {
              const on = escEdit.v.includes(s)
              return (
                <button key={s} type="button" onClick={() => setEscEdit({ id: u.id, v: on ? escEdit.v.filter(x => x !== s) : [...escEdit.v, s] })}
                  className="px-2.5 h-8 rounded-lg text-xs font-semibold"
                  style={on ? { background: 'color-mix(in srgb, var(--sys-accent) 18%, transparent)', border: '1px solid var(--sys-accent)', color: 'var(--sys-accent)' }
                    : { background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)', color: '#9ca3af' }}>
                  {on ? '✓ ' : ''}{n}
                </button>
              )
            })}
                    <button onClick={salvarEsc} disabled={busyId === u.id} className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-xs font-semibold text-white disabled:opacity-50" style={{ background: 'var(--sys-accent)' }}>
                      {busyId === u.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Salvar
                    </button>
                    <button onClick={() => setEscEdit(null)} className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-xs font-semibold text-gray-400" style={{ background: 'var(--sys-surface-3)' }}><X size={13} /> Cancelar</button>
                  </div>
                )}
                {depsEdit?.id === u.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <DepartamentosPicker value={depsEdit.v} onChange={v => setDepsEdit({ id: u.id, v })} compacto />
                    <button onClick={salvarDeps} disabled={busyId === u.id} className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-xs font-semibold text-white disabled:opacity-50" style={{ background: 'var(--sys-accent)' }}>
                      {busyId === u.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Salvar
                    </button>
                    <button onClick={() => setDepsEdit(null)} className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-xs font-semibold text-gray-400" style={{ background: 'var(--sys-surface-3)' }}><X size={13} /> Cancelar</button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button onClick={() => setEscEdit({ id: u.id, v: u.escritorios ?? [] })} title="Escritórios liberados (Nauta, Atuan...)"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold text-gray-300" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>
                  <KeyRound size={14} /> Escritórios
                </button>
                <button onClick={() => setDepsEdit({ id: u.id, v: u.departamentos ?? [] })} title="Departamentos nas Acessórias"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold text-gray-300" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>
                  <Building2 size={14} /> Departamentos
                </button>
                <button onClick={() => setEditing(u)} title="Editar"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold text-gray-300" style={{ background: 'var(--sys-surface-3)', border: '1px solid var(--sys-border-2)' }}>
                  <Pencil size={14} /> Editar
                </button>
                <button onClick={() => handleReset(u)} disabled={busyId === u.id} title="Resetar senha"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold disabled:opacity-50"
                  style={{ background: 'rgba(124,111,255,0.12)', border: '1px solid rgba(124,111,255,0.3)', color: '#a99bff' }}>
                  {busyId === u.id ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} Resetar
                </button>
                <button onClick={() => handleDelete(u)} disabled={busyId === u.id} title="Excluir"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold disabled:opacity-50"
                  style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171' }}>
                  <Trash2 size={14} /> Excluir
                </button>
              </div>
            </div>
          ))}
          {users.length === 0 && <p className="text-gray-600 text-sm text-center py-10">Nenhum usuário encontrado.</p>}
        </div>
      )}

      {editing && <EditUsuarioModal user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}
