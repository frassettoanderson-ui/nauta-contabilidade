// Acessórias › Administrativo › Robôs — Central dos Robôs (veio do painel da Atuan em 04/11/2026).
// Todos os robôs e processos automáticos (PC do escritório, Elliza, Domínio, servidor e Claude), na ordem do caminho
// do cliente. O cadastro oficial mora no PC (comum/robos_cadastro.py → robos.json); a situação vem de
// comum/robos_status.py pela ponte do escritório (/atuan/robos).
//   - Verde ok · amarelo atrasado · vermelho erro · azul pausado.
//   - Rodar agora / pausar / retomar: só administrador; tudo fica registrado com quem fez e quando.
//   - "Sem cadastro": robô rodando que não está na lista oficial.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Printer, RefreshCw, StepForward } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui';
import { erroMsg } from '../societario/modais';

interface Robo {
  id: string; nome: string; desc: string; grupo: string; onde: string; quando: string; situacao: string; estado: string;
  texto: string; cliente?: string; depende?: string[]; ultima_txt?: string; proxima_txt?: string;
  controle: { rodar?: boolean; pausar?: boolean; retomar?: boolean };
}
// 07/11/2026 (usuário): avisos e erros dos robôs (não vão mais ao grupo do WhatsApp) e senhas/acessos que eles usam
interface Aviso {
  id: string; tipo: string; texto: string; primeiro: number; ultimo: number; vezes: number; resolvido?: number; por?: string;
}
interface Acesso {
  id: string; nome: string; usa: string; estado: string; texto: string; atualizado: number | null; teste: boolean;
  campos: { k: string; rot: string; segredo: boolean; preenchido: boolean; valor: string }[];
}
interface Dados {
  robos: Robo[]; grupos: { id: string; nome: string }[]; admin: boolean; acoes?: string[]; agora: number;
  servidor_lido?: string; sem_cadastro?: { nome: string; onde: string; detalhe?: string }[]; contagem?: Record<string, number>;
  avisos?: Aviso[]; acessos?: Acesso[]; email?: string;
}
const TIPOS_AVISO: Record<string, { rot: string; cor: string }> = {
  erro: { rot: 'Erro', cor: '#fb7185' }, entrega: { rot: 'Envio ao cliente', cor: '#fbbf24' }, manutencao: { rot: 'Informativo', cor: '#94a3b8' },
};
const COR_ACESSO: Record<string, string> = { ok: '#22d3a6', erro: '#fb7185', vazio: '#fbbf24' };
const ROT_ACESSO: Record<string, string> = { ok: 'Funcionando', erro: 'Com problema', vazio: 'Falta preencher' };
const quando = (ts?: number | null) => (ts ? new Date(ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

const INTERVALO = 30000;
const ESTADOS: Record<string, { rot: string; cor: string; peso: number }> = {
  ok: { rot: 'Funcionando', cor: '#22d3a6', peso: 6 },
  atencao: { rot: 'Atrasado', cor: '#fbbf24', peso: 2 },
  erro: { rot: 'Com erro', cor: '#fb7185', peso: 1 },
  aguardando: { rot: 'Aguardando', cor: '#a5b4fc', peso: 3 },
  pausado: { rot: 'Pausado', cor: '#60a5fa', peso: 4 },
  teste: { rot: 'Em teste', cor: '#c084fc', peso: 5 },
  info: { rot: 'Sem sinal próprio', cor: '#94a3b8', peso: 7 },
  manual: { rot: 'Manual', cor: '#94a3b8', peso: 8 },
  desligado: { rot: 'Desligado', cor: '#64748b', peso: 9 },
  construcao: { rot: 'Em construção', cor: '#f0abfc', peso: 9 },
  externo: { rot: 'Externo', cor: '#64748b', peso: 10 },
};
const ONDE: Record<string, string> = { pc: 'PC do escritório', elliza: 'Elliza', dominio: 'Domínio', servidor: 'Servidor', claude: 'Claude', painel: 'Painel' };
const SITUACAO: Record<string, string> = { producao: 'em produção', teste: 'em teste', pausado: 'pausado', desligado: 'desligado', construcao: 'em construção', manual: 'manual', externo: 'externo' };
const estadoDe = (r: Robo) => (r.situacao === 'teste' && r.estado === 'ok' ? 'teste' : r.estado);
const est = (r: Robo) => ESTADOS[estadoDe(r)] ?? ESTADOS.info;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const BTN = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-400/20 bg-white/10 px-3 py-1.5 text-[12px] text-white hover:border-cyan-400/50 hover:bg-cyan-400/20 disabled:opacity-45';

function Anel({ ok, total }: { ok: number; total: number }) {
  const r = 64, c = 2 * Math.PI * r, p = total ? ok / total : 0;
  return (
    <div className="relative h-[150px] w-[150px] shrink-0">
      <svg width="150" height="150" viewBox="0 0 150 150" className="-rotate-90">
        <defs><linearGradient id="rbGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient></defs>
        <circle cx="75" cy="75" r={r} fill="none" stroke="rgba(148,163,184,.15)" strokeWidth="12" />
        <circle cx="75" cy="75" r={r} fill="none" stroke="url(#rbGrad)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(c * p).toFixed(1)} ${c.toFixed(1)}`} />
      </svg>
      <b className="absolute inset-0 grid place-items-center text-center text-[2rem] leading-tight text-white">
        <span>{Math.round(p * 100)}%<small className="block text-[.72rem] font-medium text-slate-400">{ok}/{total} em dia</small></span>
      </b>
    </div>
  );
}

export default function Robos() {
  const toast = useToast();
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState('todos');
  const [onde, setOnde] = useState('');
  const [busca, setBusca] = useState('');
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const [agindo, setAgindo] = useState<string | null>(null);
  const [verResolvidos, setVerResolvidos] = useState(false);
  const [form, setForm] = useState<Record<string, Record<string, string>>>({});  // o que está sendo digitado em Senhas e acessos
  const ocupado = useRef(false);

  async function resolverAviso(a: Aviso) {
    ocupado.current = true; setAgindo('aviso' + a.id);
    try { const res = await api.post<{ msg?: string }>('/atuan/robos/aviso', { id: a.id }); toast('ok', res?.msg || 'Feito.'); }
    catch (e) { toast('erro', erroMsg(e)); }
    finally { ocupado.current = false; setAgindo(null); carregar(); }
  }

  async function salvarAcesso(a: Acesso) {
    const valores = Object.fromEntries(Object.entries(form[a.id] || {}).filter(([, v]) => v.trim() !== ''));
    if (!Object.keys(valores).length) { toast('erro', 'Nada mudou: digite o que quer atualizar.'); return; }
    ocupado.current = true; setAgindo('acesso' + a.id);
    try {
      const res = await api.post<{ msg?: string; ok?: boolean }>('/atuan/robos/acesso', { id: a.id, valores });
      toast(res?.ok === false ? 'erro' : 'ok', res?.msg || 'Salvo.');
      setForm((f) => ({ ...f, [a.id]: {} }));
    } catch (e) { toast('erro', erroMsg(e)); }
    finally { ocupado.current = false; setAgindo(null); setTimeout(carregar, 1000); }
  }

  const carregar = useCallback(async () => {
    if (ocupado.current) return;
    try { setDados(await api.get<Dados>('/atuan/robos')); setErro(null); }
    catch (e) { setErro(erroMsg(e)); }
  }, []);
  useEffect(() => { carregar(); const t = setInterval(carregar, INTERVALO); return () => clearInterval(t); }, [carregar]);

  const contagem = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of dados?.robos ?? []) { const k = estadoDe(r); c[k] = (c[k] || 0) + 1; }
    return c;
  }, [dados]);
  const acompanhados = (dados?.robos ?? []).filter((r) => !['info', 'manual', 'desligado', 'construcao', 'externo'].includes(r.estado));
  const emDia = acompanhados.filter((r) => ['ok', 'teste', 'pausado', 'aguardando'].includes(estadoDe(r))).length;

  function passa(r: Robo) {
    const e = estadoDe(r);
    if (filtro === 'problema' && !(e === 'erro' || e === 'atencao')) return false;
    if (filtro !== 'todos' && filtro !== 'problema' && e !== filtro) return false;
    if (onde && r.onde !== onde) return false;
    if (busca && !`${r.nome} ${r.desc} ${r.texto}`.toLowerCase().includes(busca.toLowerCase())) return false;
    return true;
  }

  async function agir(r: Robo, acao: 'rodar' | 'pausar' | 'retomar') {
    const pergunta = { rodar: `Rodar agora: ${r.nome}?`, pausar: `Pausar: ${r.nome}?\n\nEle não roda até ser retomado.`, retomar: `Retomar: ${r.nome}?` }[acao];
    if (!confirm(pergunta)) return;
    ocupado.current = true; setAgindo(r.id + acao);
    try { const res = await api.post<{ msg?: string }>('/atuan/robos/acao', { id: r.id, acao }); toast('ok', res?.msg || 'Feito.'); }
    catch (e) { toast('erro', erroMsg(e)); }
    finally { ocupado.current = false; setAgindo(null); setTimeout(carregar, 1500); }
  }

  // Panorama formal para imprimir ou salvar em PDF (Ctrl+P → "Salvar como PDF")
  function relatorio() {
    if (!dados) return;
    const quando = new Date(dados.agora * 1000).toLocaleString('pt-BR');
    let linhas = '';
    dados.grupos.forEach((g, gi) => {
      const lista = dados.robos.filter((r) => r.grupo === g.id);
      if (!lista.length) return;
      linhas += `<tr class="g"><td colspan="6">${gi + 1}. ${esc(g.nome)} (${lista.length})</td></tr>`;
      lista.forEach((r) => {
        const e = est(r);
        linhas += `<tr><td><b>${esc(r.nome)}</b><br><span>${esc(r.desc)}</span></td><td>${esc(ONDE[r.onde] || r.onde)}</td><td>${esc(r.quando)}</td>` +
          `<td>${esc(SITUACAO[r.situacao] || r.situacao)}${r.cliente ? '<br><span>fala com cliente</span>' : ''}</td>` +
          `<td><i style="background:${e.cor}"></i>${esc(e.rot)}<br><span>${esc(r.texto)}</span></td><td>${esc(r.ultima_txt || '—')}</td></tr>`;
      });
    });
    const c = dados.contagem || {};
    const w = window.open('', '_blank');
    if (!w) { toast('erro', 'O navegador bloqueou a janela do relatório. Libere pop-ups para este site.'); return; }
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Robôs da Atuan — ${esc(quando)}</title><style>` +
      'body{font-family:Inter,Segoe UI,sans-serif;color:#1f2937;margin:24px}h1{font-size:20px;margin:0}p.s{color:#4b5563;margin:4px 0 14px;font-size:12px}' +
      'table{width:100%;border-collapse:collapse;font-size:11px}td{border-bottom:1px solid #e5e7eb;padding:6px;vertical-align:top}' +
      'tr.g td{background:#0f172a;color:#fff;font-weight:700;font-size:12px}span{color:#4b5563}i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}' +
      'th{text-align:left;font-size:11px;color:#374151;border-bottom:2px solid #111827;padding:6px}@media print{body{margin:10mm}tr{page-break-inside:avoid}}</style></head><body>' +
      `<h1>Central dos Robôs — Atuan</h1><p class="s">Situação em ${esc(quando)} · ${dados.robos.length} robôs e processos · ${c.ok || 0} funcionando · ` +
      `${c.erro || 0} com erro · ${c.atencao || 0} atrasados · ${c.pausado || 0} pausados · ` +
      `${dados.sem_cadastro?.length ? `${dados.sem_cadastro.length} sem cadastro` : 'nenhum robô fora do cadastro'}</p>` +
      '<table><thead><tr><th>Robô / o que faz</th><th>Onde</th><th>Quando</th><th>Situação</th><th>Agora</th><th>Última vez</th></tr></thead><tbody>' +
      `${linhas}</tbody></table><script>window.onload=function(){window.print();};</scr` + 'ipt></body></html>');
    w.document.close();
  }

  const fundo = { background: 'radial-gradient(1200px 500px at 10% -10%,rgba(34,211,238,.18),transparent 60%),radial-gradient(900px 500px at 100% 0%,rgba(139,92,246,.20),transparent 60%),linear-gradient(180deg,#0a1328,#070d1c 55%)' };
  const ordem = Object.keys(ESTADOS).sort((a, b) => ESTADOS[a].peso - ESTADOS[b].peso);
  const CHIP = 'min-w-[120px] rounded-2xl border px-3.5 py-2.5 text-left transition hover:-translate-y-0.5';
  let n = 0;

  return (
    <div className="-m-6 min-h-full p-4">
      <div className="relative overflow-hidden rounded-[22px] p-5 text-[#e6edf7]" style={fundo}>
        {!dados ? (
          <div className="py-3 text-[.85rem] text-slate-400">{erro || 'Ligando a central dos robôs…'}</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="grid h-[52px] w-[52px] place-items-center rounded-2xl text-[26px]" style={{ background: 'linear-gradient(135deg,#22d3ee,#8b5cf6)', boxShadow: '0 0 30px rgba(34,211,238,.45)' }}>🤖</div>
                <div>
                  <h2 className="text-[1.35rem] font-semibold text-white">Central dos Robôs</h2>
                  <p className="text-[.85rem] text-slate-400">Todos os robôs e processos automáticos da Atuan, na ordem do caminho do cliente.</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[.8rem] text-slate-400">
                <span className="h-[9px] w-[9px] animate-pulse rounded-full bg-[#22d3a6]" />
                ao vivo · atualizado {new Date(dados.agora * 1000).toLocaleTimeString('pt-BR')}{dados.servidor_lido ? ` · servidor lido ${dados.servidor_lido}` : ''}
                {erro && <span className="text-rose-300">· {erro}</span>}
                <button onClick={carregar} className={BTN} title="Atualizar"><RefreshCw size={13} /></button>
                <button onClick={relatorio} className={BTN}><Printer size={13} /> Relatório (PDF)</button>
              </div>
            </div>

            <div className="mt-5 grid items-center gap-5 md:grid-cols-[auto_1fr]">
              <Anel ok={emDia} total={acompanhados.length} />
              <div className="flex flex-wrap gap-2.5">
                <button onClick={() => setFiltro('todos')} className={`${CHIP} ${filtro === 'todos' ? 'border-cyan-400/60' : 'border-slate-400/15'} bg-white/5`}>
                  <strong className="block text-[1.5rem] text-white">{dados.robos.length}</strong><span className="text-[.78rem] text-slate-400">todos os robôs e processos</span>
                </button>
                <button onClick={() => setFiltro('problema')} className={`${CHIP} ${filtro === 'problema' ? 'border-cyan-400/60' : 'border-slate-400/15'} bg-white/5`}>
                  <strong className="block text-[1.5rem] text-white">{(contagem.erro || 0) + (contagem.atencao || 0)}</strong>
                  <span className="flex items-center gap-1.5 text-[.78rem] text-slate-400"><i className="h-2 w-2 rounded-full bg-[#fb7185]" />precisam de atenção</span>
                </button>
                {ordem.filter((k) => contagem[k]).map((k) => (
                  <button key={k} onClick={() => setFiltro(k)} className={`${CHIP} ${filtro === k ? 'border-cyan-400/60' : 'border-slate-400/15'} bg-white/5`}>
                    <strong className="block text-[1.5rem] text-white">{contagem[k]}</strong>
                    <span className="flex items-center gap-1.5 text-[.78rem] text-slate-400"><i className="h-2 w-2 rounded-full" style={{ background: ESTADOS[k].cor }} />{ESTADOS[k].rot}</span>
                  </button>
                ))}
              </div>
            </div>

            {!!dados.sem_cadastro?.length && (
              <div className="mt-4 rounded-2xl border border-rose-400/45 bg-rose-400/10 px-4 py-3.5">
                <h4 className="mb-1.5 text-[.95rem] font-semibold text-rose-200">⚠ {dados.sem_cadastro.length} robô(s) rodando que não estão no cadastro oficial</h4>
                <ul className="text-[.85rem] text-rose-100">{dados.sem_cadastro.map((x, i) => <li key={i}><b>{x.nome}</b> — {x.onde}{x.detalhe ? ` · ${x.detalhe}` : ''}</li>)}</ul>
              </div>
            )}

            {(() => {
              const todos = dados.avisos ?? [];
              const abertosAv = todos.filter((a) => !a.resolvido);
              const lista = verResolvidos ? todos : abertosAv;
              return (
                <section className={`mt-5 rounded-2xl border px-4 py-3.5 ${abertosAv.length ? 'border-rose-400/50 bg-rose-400/[.07]' : 'border-slate-400/15 bg-white/5'}`}>
                  <div className="mb-2 flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-semibold text-white">{abertosAv.length ? '⚠ Avisos e erros dos robôs' : '✅ Avisos e erros dos robôs'}</h3>
                    <em className="text-[.8rem] not-italic text-slate-400">{abertosAv.length ? `${abertosAv.length} em aberto` : 'nada em aberto'} · antes iam para o grupo do WhatsApp</em>
                    <span className="h-px flex-1" style={{ background: 'linear-gradient(90deg,rgba(103,232,249,.5),transparent)' }} />
                    <button onClick={() => setVerResolvidos((v) => !v)} className={BTN}>{verResolvidos ? 'Esconder resolvidos' : 'Ver resolvidos (7 dias)'}</button>
                  </div>
                  {lista.length ? lista.map((a) => {
                    const t = TIPOS_AVISO[a.tipo] ?? TIPOS_AVISO.manutencao;
                    return (
                      <div key={a.id} className="flex items-start gap-3 border-t border-dashed border-slate-400/15 py-2.5 first:border-t-0">
                        <span className="mt-0.5 shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[.68rem]" style={{ color: t.cor, borderColor: t.cor + '66', background: t.cor + '22' }}>{t.rot}</span>
                        <p className={`min-w-0 flex-1 break-words text-[.85rem] leading-snug ${a.resolvido ? 'text-slate-500 line-through' : 'text-slate-100'}`}>
                          {a.texto}
                          <small className="mt-0.5 block text-[.74rem] text-slate-400 no-underline">
                            {a.vezes > 1 ? `${a.vezes} vezes · desde ${quando(a.primeiro)} · última ` : ''}{quando(a.ultimo)}
                            {a.resolvido ? ` · resolvido por ${a.por || '—'} em ${quando(a.resolvido)}` : ''}
                          </small>
                        </p>
                        {!a.resolvido && dados.admin && (
                          <button onClick={() => resolverAviso(a)} disabled={!!agindo} className={BTN}>✓ Resolvido</button>
                        )}
                      </div>
                    );
                  }) : <div className="py-2 text-[.85rem] text-slate-400">Nenhum aviso em aberto. Quando um robô der erro, ficar parado ou um envio ao cliente falhar, aparece aqui.</div>}
                </section>
              );
            })()}

            {!!dados.acessos?.length && (() => {
              const probl = dados.acessos!.filter((a) => a.estado !== 'ok').length;
              return (
                <section className={`mt-4 rounded-2xl border px-4 py-3.5 ${probl ? 'border-rose-400/50 bg-rose-400/[.07]' : 'border-slate-400/15 bg-white/5'}`}>
                  <div className="mb-2 flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-semibold text-white">🔑 Senhas e acessos dos robôs</h3>
                    <em className="text-[.8rem] not-italic text-slate-400">
                      {probl ? `${probl} precisam de atenção` : 'todos em dia'}{dados.admin ? ' · a senha salva nunca volta para a tela' : ' · só o administrador pode alterar'}
                    </em>
                  </div>
                  {!dados.admin && (
                    <p className="mb-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[.8rem] text-amber-100">
                      Você entrou como <b>{dados.email || 'usuário sem e-mail'}</b>, que não está na lista de administradores dos robôs.
                      Peça ao Claude para liberar este e-mail e os campos para digitar a senha aparecem aqui.
                    </p>
                  )}
                  <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))' }}>
                    {dados.acessos!.map((a) => {
                      const cor = COR_ACESSO[a.estado] ?? '#94a3b8';
                      return (
                        <div key={a.id} className="relative overflow-hidden rounded-xl border border-slate-400/15 bg-white/[.03] p-3">
                          <span className="absolute bottom-0 left-0 top-0 w-[3px]" style={{ background: cor }} />
                          <h4 className="flex items-center gap-2 text-[.9rem] font-semibold text-white">
                            <span className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ background: cor, boxShadow: `0 0 10px ${cor}` }} />{a.nome}
                          </h4>
                          <div className="mt-1 text-[.76rem] text-slate-400"><span style={{ color: cor }}>{ROT_ACESSO[a.estado] ?? a.estado}</span> · {a.texto}</div>
                          <div className="mt-1 text-[.76rem] text-slate-400">Usado por: {a.usa}{a.atualizado ? ` · atualizado ${quando(a.atualizado)}` : ''}</div>
                          {dados.admin && (
                            <>
                              {a.campos.map((c) => (
                                <label key={c.k} className="mt-2 block text-[.74rem] text-slate-400">{c.rot}
                                  <input type={c.segredo ? 'password' : 'text'} autoComplete={c.segredo ? 'new-password' : 'off'}
                                    value={form[a.id]?.[c.k] ?? (c.segredo ? '' : c.valor)}
                                    onFocus={() => { ocupado.current = true; }} onBlur={() => { ocupado.current = !!agindo; }}
                                    onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, [a.id]: { ...(f[a.id] || {}), [c.k]: v } })); }}
                                    placeholder={c.segredo ? (c.preenchido ? '•••••• (deixe em branco para manter)' : 'digite a senha') : c.valor}
                                    className="mt-1 w-full rounded-lg border border-slate-400/15 bg-white/5 px-2.5 py-2 text-[.85rem] text-white outline-none placeholder:text-slate-500" />
                                </label>
                              ))}
                              <div className="flex flex-wrap gap-2 pt-2">
                                <button onClick={() => salvarAcesso(a)} disabled={!!agindo} className={BTN}>
                                  {agindo === 'acesso' + a.id ? 'Salvando…' : a.teste ? '💾 Salvar e testar o login' : '💾 Salvar'}
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })()}

            <div className="mb-1.5 mt-5 flex flex-wrap items-center gap-2.5">
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar robô (ex.: guias, WhatsApp, Domínio)"
                className="min-w-[200px] flex-1 rounded-xl border border-slate-400/15 bg-white/5 px-3.5 py-2.5 text-white outline-none placeholder:text-slate-500" />
              <select value={onde} onChange={(e) => setOnde(e.target.value)} className="rounded-xl border border-slate-400/15 bg-white/5 px-3 py-2.5 text-white">
                <option value="" className="text-slate-900">Todos os lugares</option>
                {Object.entries(ONDE).map(([k, v]) => <option key={k} value={k} className="text-slate-900">{v}</option>)}
              </select>
            </div>

            {dados.grupos.map((g) => {
              const lista = dados.robos.filter((r) => r.grupo === g.id && passa(r));
              if (!lista.length) return null;
              n++;
              const probl = lista.filter((r) => r.estado === 'erro' || r.estado === 'atencao').length;
              return (
                <section key={g.id} className="mt-5">
                  <div className="mb-2.5 flex items-center gap-3">
                    <span className="grid h-[30px] w-[30px] place-items-center rounded-[10px] text-[.85rem] font-bold text-[#0a1328]" style={{ background: 'linear-gradient(135deg,#67e8f9,#a78bfa)' }}>{n}</span>
                    <h3 className="text-base font-semibold text-white">{g.nome}</h3>
                    <em className="text-[.8rem] not-italic text-slate-400">{lista.length}{probl ? ` · ${probl} com problema` : ''}</em>
                    <span className="h-px flex-1" style={{ background: 'linear-gradient(90deg,rgba(103,232,249,.5),transparent)' }} />
                  </div>
                  <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))' }}>
                    {lista.map((r) => {
                      const e = est(r), es = estadoDe(r), aberto = !!abertos[r.id];
                      const sub = r.id.indexOf('.') > 0 && !!r.depende?.length && /^(dist|guias)$/.test(r.depende[0]) && r.id !== 'guias';
                      const tempo = [r.ultima_txt && `último: ${r.ultima_txt}`, r.proxima_txt && `próximo: ${r.proxima_txt}`].filter(Boolean).join(' · ');
                      return (
                        <div key={r.id} onClick={() => setAbertos((a) => ({ ...a, [r.id]: !a[r.id] }))}
                          className={`relative cursor-pointer overflow-hidden rounded-2xl border border-slate-400/15 bg-white/5 transition hover:-translate-y-0.5 hover:shadow-[0_10px_30px_rgba(0,0,0,.35)] ${sub ? 'py-2 pl-7 pr-3' : 'px-3.5 py-3'}`}>
                          <span className="absolute bottom-0 left-0 top-0 w-[3px]" style={{ background: e.cor }} />
                          {sub && <span className="absolute left-2.5 top-2 text-slate-500">↳</span>}
                          <h4 className="flex items-center gap-2 text-[.9rem] font-semibold leading-tight text-white">
                            <span className={`h-[9px] w-[9px] shrink-0 rounded-full ${es === 'ok' || es === 'teste' ? 'animate-pulse' : ''}`} style={{ background: e.cor, boxShadow: `0 0 10px ${e.cor}` }} />{r.nome}
                          </h4>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[.76rem] text-slate-400">
                            <span style={{ color: e.cor }}>{e.rot}</span>
                            <span className="rounded-full border border-slate-400/15 px-2 text-[.68rem] text-slate-300">{ONDE[r.onde] || r.onde}</span>
                            {r.cliente && <span className="rounded-full border border-slate-400/15 px-2 text-[.68rem] text-slate-300" title="Fala com cliente">💬 cliente</span>}
                          </div>
                          <div className="mt-1 truncate text-[.78rem] text-slate-300" title={r.texto}>{r.texto || '—'}</div>
                          {tempo && <div className="mt-1 text-[.76rem] text-slate-400">{tempo}</div>}
                          {aberto && (
                            <div onClick={(ev) => ev.stopPropagation()} className="mt-2.5 cursor-default space-y-1 border-t border-dashed border-slate-400/15 pt-2.5 text-[.8rem] text-slate-300">
                              <p>{r.desc}</p>
                              <p><b className="text-white">Quando:</b> {r.quando} · <b className="text-white">Onde:</b> {ONDE[r.onde] || r.onde} · <b className="text-white">Situação:</b> {SITUACAO[r.situacao] || r.situacao}</p>
                              {r.cliente && <p><b className="text-white">Fala com cliente:</b> {r.cliente}</p>}
                              {!!r.depende?.length && <p><b className="text-white">Depende de:</b> {r.depende.join(', ')}</p>}
                              <p><b className="text-white">Agora:</b> {r.texto}</p>
                              {dados.admin ? (
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {r.controle.rodar && <button onClick={() => agir(r, 'rodar')} disabled={!!agindo} className={BTN}><Play size={12} /> Rodar agora</button>}
                                  {r.controle.pausar && <button onClick={() => agir(r, 'pausar')} disabled={!!agindo} className={BTN}><Pause size={12} /> Pausar</button>}
                                  {r.controle.retomar && <button onClick={() => agir(r, 'retomar')} disabled={!!agindo} className={BTN}><StepForward size={12} /> Retomar</button>}
                                </div>
                              ) : <p className="text-slate-500">Os botões aparecem só para o administrador.</p>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {n === 0 && <div className="py-3 text-[.85rem] text-slate-400">Nenhum robô com esse filtro.</div>}

            <div className="mt-6 grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-400/15 bg-white/5 px-4 py-3.5 text-[.82rem] text-slate-300">
                <h4 className="mb-2 text-[.92rem] font-semibold text-white">Últimas ações</h4>
                {dados.acoes?.length ? <ul className="space-y-0.5">{dados.acoes.slice(0, 12).map((a, i) => <li key={i}>{a}</li>)}</ul> : <div className="text-slate-400">Nenhuma ainda.</div>}
              </div>
              <div className="rounded-2xl border border-slate-400/15 bg-white/5 px-4 py-3.5 text-[.82rem] text-slate-300">
                <h4 className="mb-2 text-[.92rem] font-semibold text-white">Como ler esta tela</h4>
                <ul className="space-y-0.5">
                  <li><b>Verde</b>: rodou certo no horário. <b>Amarelo</b>: está atrasado. <b>Vermelho</b>: deu erro.</li>
                  <li><b>Azul</b>: pausado. <b>Cinza</b>: manual, desligado ou sem sinal próprio.</li>
                  <li>Clique num robô para ver o que ele faz, de quem depende e os botões.</li>
                  <li>Rotinas da Domínio são acompanhadas pelo que entregam; não dá para pausá-las daqui.</li>
                  <li>Nada vai para cliente sem aprovação: isso continua em Entregas de documentos.</li>
                </ul>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
