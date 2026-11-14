// Nauta (14/11/2026): painel dos Alvarás reestruturado — visão geral limpa: números principais (clicáveis → Vencimentos já
// filtrado), "o que precisa de atenção" (vencidas + vencem em 30 dias), licenças por tipo e legalização por etapa.
// A lista completa fica em Vencimentos e renovações (filtro novo). A Atuan continua com o painel antigo.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Download, AlertTriangle, CalendarClock, ShieldCheck, Workflow, ChevronRight, RefreshCw, FileSpreadsheet, Repeat } from 'lucide-react';
import { useAuth, temPermissao } from '../../lib/auth';
import { useToast } from '../../components/ui';
import { COR, ETAPAS_LEGAL, alvApi, nomeLic, diasAte, dataBR, hojeISO, situacaoEfetiva, type Licenca } from './comum';
import { LicencaModal, CorrigirTipoModal, BotaoImportar, modeloExcel, exportarExcel, erroMsg } from './modais';
import { useAlvaras } from './Painel';

const tipoDe = (l: Licenca) => (/vigil/i.test(l.tipo) ? 'Vigilância Sanitária' : l.tipo);
const CORES_TIPO = ['#F47920', '#3B82F6', '#22C55E', '#A855F7', '#14B8A6', '#94A3B8'];

function Kpi({ icone: I, cor, titulo, valor, detalhe, onClick }: { icone: typeof ShieldCheck; cor: string; titulo: string; valor: number | string; detalhe: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full" style={{ background: `${cor}1f`, color: cor }}><I size={21} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold uppercase tracking-wide text-slate-500">{titulo}</span>
        <span className="block text-[26px] font-bold leading-tight text-slate-800">{valor}</span>
        <span className="block truncate text-[12px] text-slate-500">{detalhe}</span>
      </span>
      <ChevronRight size={18} className="text-slate-300 transition group-hover:text-slate-500" />
    </button>
  );
}

function Cartao({ titulo, acao, children, className = '' }: { titulo: React.ReactNode; acao?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div className="text-[14px] font-semibold text-slate-700">{titulo}</div>{acao}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export default function PainelNauta() {
  const { sessao } = useAuth();
  const podeOperar = temPermissao(sessao, 'alvaras_operar');
  const toast = useToast();
  const navigate = useNavigate();
  const { licencas, legalizacoes, empresas, recarregar } = useAlvaras();
  const [editar, setEditar] = useState<Licenca | null | 'novo'>(null);
  const [corrigir, setCorrigir] = useState(false);
  const [verTudo, setVerTudo] = useState(false);

  const ativas = useMemo(() => licencas.filter((l) => !l.inativo), [licencas]);
  const comValidade = ativas.filter((l) => l.validade);
  const emDia = comValidade.filter((l) => (diasAte(l.validade) ?? -1) >= 0).length;
  const pct = comValidade.length ? Math.round((emDia / comValidade.length) * 100) : 100;
  const vencidas = ativas.filter((l) => { const d = diasAte(l.validade); return d !== null && d < 0; });
  const vence30 = ativas.filter((l) => { const d = diasAte(l.validade); return d !== null && d >= 0 && d <= 30; });
  const semValidade = ativas.filter((l) => !l.validade).length;
  const quadro = legalizacoes.filter((c) => !c.inativo && !c.ocultoNoIniciar);
  const emCurso = quadro.filter((c) => c.etapa !== 'Concluído');
  const emExig = ativas.filter((l) => situacaoEfetiva(l) === 'Em exigência').length;

  const atencao = useMemo(() => [...vencidas, ...vence30].sort((a, b) => (diasAte(a.validade) ?? 0) - (diasAte(b.validade) ?? 0)), [vencidas, vence30]);
  const porTipo = useMemo(() => {
    const m = new Map<string, { total: number; venc: number }>();
    for (const l of ativas) { const t = tipoDe(l); const x = m.get(t) ?? { total: 0, venc: 0 }; x.total++; if ((diasAte(l.validade) ?? 0) < 0 && l.validade) x.venc++; m.set(t, x); }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [ativas]);
  const maxEtapa = Math.max(1, ...ETAPAS_LEGAL.map((e) => quadro.filter((c) => c.etapa === e).length));

  const irVenc = (validade: string) => navigate(`/alvaras/vencimentos${validade ? `?validade=${validade}` : ''}`);
  async function renovar(l: Licenca) {
    if (!l.validade) return toast('erro', 'Cadastre a validade antes de renovar.');
    const nova = new Date(`${l.validade.slice(0, 10)}T00:00:00Z`); nova.setUTCFullYear(nova.getUTCFullYear() + 1);
    if (!confirm(`Renovar ${nomeLic(l)} — ${l.tipo} até ${dataBR(nova.toISOString().slice(0, 10))}?`)) return;
    try { await alvApi.renovar(l.id); toast('ok', 'Licença renovada por mais 1 ano.'); recarregar(); } catch (e) { toast('erro', erroMsg(e)); }
  }

  const BTN = 'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold transition';
  return (
    <div className="-m-6 min-h-full space-y-4 bg-fundo p-4 text-[13px]">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-5 py-4 text-white shadow-sm" style={{ background: COR.marinho }}>
        <div>
          <div className="text-[11px] uppercase tracking-[0.15em] text-slate-300">Alvarás e licenças · {dataBR(hojeISO())}</div>
          <div className="text-[20px] font-bold">Central de licenciamento</div>
          <div className="mt-1 flex items-center gap-2 text-[12px] text-slate-300">
            <span className="inline-block h-1.5 w-40 overflow-hidden rounded-full bg-white/15"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 85 ? COR.ok : pct >= 60 ? COR.aviso : COR.erro }} /></span>
            {pct}% em dia · {emDia} de {comValidade.length} com validade futura
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => exportarExcel(licencas)} className={`${BTN} bg-white/10 text-white hover:bg-white/20`}><Download size={15} /> Exportar</button>
          <button type="button" onClick={modeloExcel} className={`${BTN} bg-white/10 text-white hover:bg-white/20`}><FileSpreadsheet size={15} /> Modelo Excel</button>
          {podeOperar && <BotaoImportar onFeito={recarregar} />}
          {podeOperar && <button type="button" onClick={() => setCorrigir(true)} className={`${BTN} bg-white/10 text-white hover:bg-white/20`}><Repeat size={15} /> Corrigir tipo</button>}
          {podeOperar && <button type="button" onClick={() => setEditar('novo')} className={`${BTN} bg-marca-500 text-white hover:bg-marca-600`}><Plus size={15} /> Novo registro</button>}
        </div>
      </div>

      {/* Números principais */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icone={ShieldCheck} cor="#22C55E" titulo="Licenças ativas" valor={ativas.length} detalhe={`${semValidade} sem validade informada`} onClick={() => irVenc('')} />
        <Kpi icone={AlertTriangle} cor={COR.erro} titulo="Vencidas" valor={vencidas.length} detalhe={vencidas.length ? 'precisam de ação imediata' : 'nenhuma vencida'} onClick={() => irVenc('venc')} />
        <Kpi icone={CalendarClock} cor={COR.aviso} titulo="Vencem em 30 dias" valor={vence30.length} detalhe={vence30.length ? 'renovar com antecedência' : 'nada vencendo no mês'} onClick={() => irVenc('30')} />
        <Kpi icone={Workflow} cor={COR.info} titulo="Em legalização" valor={emCurso.length} detalhe={emExig ? `${emExig} em exigência no órgão` : 'processos no Kanban'} onClick={() => navigate('/alvaras/kanban')} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* Atenção agora */}
        <Cartao className="xl:col-span-2"
          titulo={<span className="flex items-center gap-2"><AlertTriangle size={16} style={{ color: COR.erro }} /> Precisa de atenção <span className="rounded-full bg-slate-100 px-2 text-[12px] font-medium text-slate-500">{atencao.length}</span></span>}
          acao={<button type="button" onClick={() => irVenc('')} className="flex items-center gap-1 text-[12px] font-semibold text-marca-600 hover:underline">Ver todas <ChevronRight size={14} /></button>}>
          {atencao.length === 0
            ? <div className="py-10 text-center text-slate-400">Tudo em dia — nenhuma licença vencida ou vencendo nos próximos 30 dias. 🎉</div>
            : (
              <div className="divide-y divide-slate-100">
                {(verTudo ? atencao : atencao.slice(0, 10)).map((l) => {
                  const d = diasAte(l.validade)!;
                  const cor = d < 0 ? COR.erro : d <= 15 ? COR.aviso : COR.info;
                  return (
                    <div key={l.id} className="flex items-center gap-3 py-2.5">
                      <span className="w-[86px] shrink-0 rounded-md py-1 text-center text-[12px] font-bold" style={{ background: `${cor}1a`, color: cor }}>
                        {d < 0 ? `há ${-d} dia${-d === 1 ? '' : 's'}` : d === 0 ? 'hoje' : `em ${d} dia${d === 1 ? '' : 's'}`}
                      </span>
                      <button type="button" onClick={() => setEditar(l)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate font-medium text-slate-700 hover:text-marca-600">{nomeLic(l)}</span>
                        <span className="block truncate text-[12px] text-slate-400">{tipoDe(l)}{l.orgao ? ` · ${l.orgao}` : ''} · validade {dataBR(l.validade?.slice(0, 10))}</span>
                      </button>
                      {podeOperar && <button type="button" title="Renovar por mais 1 ano" onClick={() => renovar(l)} className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[12px] font-semibold text-slate-600 hover:bg-slate-50"><RefreshCw size={13} /> +1 ano</button>}
                    </div>
                  );
                })}
              </div>
            )}
          {atencao.length > 10 && (
            <button type="button" onClick={() => setVerTudo((v) => !v)} className="mt-2 w-full rounded-md bg-slate-50 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-100">
              {verTudo ? 'Mostrar menos' : `Mostrar mais ${atencao.length - 10}`}
            </button>
          )}
        </Cartao>

        <div className="space-y-4">
          {/* Por tipo */}
          <Cartao titulo="Licenças por tipo">
            <div className="space-y-3">
              {porTipo.map(([t, x], i) => (
                <div key={t}>
                  <div className="mb-1 flex items-center justify-between text-[12px]">
                    <span className="font-medium text-slate-600">{t}</span>
                    <span className="text-slate-500"><b className="text-slate-700">{x.total}</b>{x.venc > 0 && <span style={{ color: COR.erro }}> · {x.venc} vencida{x.venc === 1 ? '' : 's'}</span>}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full" style={{ width: `${(x.total / Math.max(1, ativas.length)) * 100}%`, background: CORES_TIPO[i % CORES_TIPO.length] }} />
                  </div>
                </div>
              ))}
              {porTipo.length === 0 && <div className="py-4 text-center text-slate-400">Nenhuma licença cadastrada.</div>}
            </div>
          </Cartao>

          {/* Legalização por etapa */}
          <Cartao titulo="Legalização por etapa"
            acao={<button type="button" onClick={() => navigate('/alvaras/kanban')} className="flex items-center gap-1 text-[12px] font-semibold text-marca-600 hover:underline">Abrir Kanban <ChevronRight size={14} /></button>}>
            <div className="space-y-2">
              {ETAPAS_LEGAL.map((e) => {
                const n = quadro.filter((c) => c.etapa === e).length;
                return (
                  <button key={e} type="button" onClick={() => navigate('/alvaras/kanban')} className="flex w-full items-center gap-3 text-left">
                    <span className="w-36 shrink-0 truncate text-[12px] text-slate-600">{e}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full" style={{ width: `${(n / maxEtapa) * 100}%`, background: e === 'Concluído' ? COR.ok : COR.info }} /></span>
                    <span className="w-6 text-right text-[13px] font-bold text-slate-700">{n}</span>
                  </button>
                );
              })}
            </div>
          </Cartao>
        </div>
      </div>

      <LicencaModal aberto={editar !== null} licenca={editar === 'novo' ? null : editar} empresas={empresas} onFechar={() => setEditar(null)} onSalvo={recarregar} podeOperar={podeOperar} />
      <CorrigirTipoModal aberto={corrigir} licencas={licencas} onFechar={() => setCorrigir(false)} onFeito={recarregar} />
    </div>
  );
}
