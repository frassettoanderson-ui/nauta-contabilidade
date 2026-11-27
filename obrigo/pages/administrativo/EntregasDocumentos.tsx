// Acessórias › Administrativo › Entregas de documentos (veio do painel da Atuan em 04/11/2026).
// Os robôs (guias, folha, boas-vindas do onboarding...) não mandam nada ao cliente sem aprovação. A fila mora no
// PC do escritório (comum/entregas_api.py), onde estão os documentos e de onde o WhatsApp sai; o servidor do Obrigô
// só repassa (/atuan/entregas). "Aprovar" = "ok N" no grupo (sai na hora); "Não enviar" = "não N" (sai da fila).
// PC desligado: a tela avisa e nada se perde. Atualiza sozinha a cada 20 s.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FileText, Loader2, RefreshCw, X } from 'lucide-react';
import { api, BASE, getAccessToken } from '../../lib/api';
import { useToast } from '../../components/ui';
import { erroMsg } from '../societario/modais';
import { useAuth } from '../../lib/auth';
import GuiasAprovar from './GuiasAprovar';

interface Arquivo { i: number; nome: string; existe: boolean; tamanho?: number }
interface Pedido {
  n: string | number; tipo: string; cliente?: string; resumo: string; documento?: string; depto?: string; fone?: string;
  criado?: number; pasta?: string; arquivos: Arquivo[]; textos: string[]; na_fila?: boolean; travado?: boolean; vencida?: string;
}
interface Feito { n: string | number; resumo: string; status: string; por?: string; em?: number }
interface Lista { pendentes: Pedido[]; recentes: Feito[] }

const INTERVALO = 20000;
const quando = (ts?: number) => (ts ? new Date(ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const tamanho = (b?: number) => (!b ? '' : b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const BADGE = 'inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold';

// 13/11/2026: Atuan segue com a fila do PC; os outros escritórios (Nauta) usam a fila do servidor (Guias para aprovar).
export default function EntregasDocumentos() {
  const { sessao } = useAuth();
  // 27/11/2026 (usuário): a Atuan passou a usar a MESMA aprovação da Nauta (Guias para aprovar, no servidor). A fila antiga do PC
  // continua embaixo (cobranças, boas-vindas e pedidos que ainda passam por ela). Cada escritório vê só os seus documentos.
  if (!/atuan/i.test(sessao?.escritorio?.nome ?? '')) return <GuiasAprovar />;
  return (
    <div className="space-y-8">
      <GuiasAprovar />
      <div>
        <h2 className="mb-2 text-sm font-semibold text-slate-500">Outros pedidos de envio (fila do escritório)</h2>
        <EntregasAtuan />
      </div>
    </div>
  );
}

function EntregasAtuan() {
  const toast = useToast();
  const [dados, setDados] = useState<Lista | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const ocupadoRef = useRef(false);

  const carregar = useCallback(async () => {
    if (ocupadoRef.current) return;
    try { setDados(await api.get<Lista>('/atuan/entregas')); setErro(null); }
    catch (e) { setErro(erroMsg(e)); }
  }, []);
  useEffect(() => { carregar(); const t = setInterval(carregar, INTERVALO); return () => clearInterval(t); }, [carregar]);

  async function decidir(p: Pedido, acao: 'ok' | 'nao') {
    const nome = p.cliente || p.resumo;
    if (acao === 'nao' && !confirm(`Não enviar o pedido nº ${p.n} — ${nome}?\n\nEle sai da fila e não vai para o cliente.`)) return;
    ocupadoRef.current = true; setOcupado(String(p.n));
    try { const r = await api.post<{ msg?: string }>('/atuan/entregas/decidir', { n: p.n, acao }); toast('ok', r?.msg || 'Feito.'); }
    catch (e) { toast('erro', erroMsg(e)); }
    finally { ocupadoRef.current = false; setOcupado(null); carregar(); }
  }

  // O arquivo vem pela API (precisa do login), então abre como blob numa aba nova
  async function abrirArquivo(p: Pedido, a: Arquivo) {
    const aba = window.open('', '_blank');
    try {
      const r = await fetch(`${BASE}/atuan/entregas/arquivo?n=${encodeURIComponent(String(p.n))}&i=${a.i}`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message || 'Não foi possível abrir o arquivo.');
      const url = URL.createObjectURL(await r.blob());
      if (aba) aba.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { aba?.close(); toast('erro', erroMsg(e)); }
  }

  const pend = dados?.pendentes ?? [];
  const rec = dados?.recentes ?? [];
  return (
    <div className="-m-6 min-h-full space-y-3 bg-fundo p-5 text-[13px]">
      <div className="rounded border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-800">Entregas de documentos — esperando aprovação</h1>
            <p className="text-slate-500">Nada vai ao cliente sem aprovação. Abra o documento, confira e aprove. Atualiza sozinho a cada 20 segundos.</p>
          </div>
          <button onClick={carregar} className="flex items-center gap-2 rounded border border-slate-300 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={14} /> Atualizar</button>
        </div>
        <div className="mt-2">
          {erro ? <span className={`${BADGE} bg-red-100 text-red-700`}>{erro}</span>
            : !dados ? <span className="text-slate-400">Carregando…</span>
            : pend.length ? <span className={`${BADGE} bg-amber-100 text-amber-700`}>{pend.length} esperando</span>
            : <span className={`${BADGE} bg-emerald-100 text-emerald-700`}>Nada esperando aprovação</span>}
        </div>
      </div>

      {pend.map((p) => (
        <div key={String(p.n)} className="rounded border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-semibold text-slate-800"><span className={`${BADGE} mr-1 bg-sky-100 text-sky-700`}>nº {p.n}</span> {p.cliente || p.resumo}</h3>
              <p className="text-slate-500">{p.documento || p.resumo}{p.depto ? ` · ${p.depto}` : ''}{p.fone ? ` · para ${p.fone}` : ''} · pedido em {quando(p.criado)}</p>
              {p.pasta && <p className="text-[12px] text-slate-400">Pasta: {p.pasta}</p>}
              {p.vencida && <p className="mt-1 rounded border border-red-300 bg-red-50 px-2 py-1 font-semibold text-red-700">⚠ GUIA VENCIDA em {p.vencida} — confira antes de aprovar (talvez precise emitir de novo).</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {p.tipo === 'envio' ? (
                <>
                  <button onClick={() => decidir(p, 'ok')} disabled={!!ocupado} className="flex items-center gap-1.5 rounded bg-status-ok px-3 py-1.5 font-medium text-white hover:bg-emerald-600 disabled:opacity-50">
                    {ocupado === String(p.n) ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Aprovar e enviar
                  </button>
                  <button onClick={() => decidir(p, 'nao')} disabled={!!ocupado} className="flex items-center gap-1.5 rounded bg-status-danger px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"><X size={14} /> Não enviar</button>
                </>
              ) : <span className="text-slate-500">Este pedido (gravar no Domínio) ainda é respondido no grupo: <b>ok {p.n}</b></span>}
            </div>
          </div>
          {(!p.na_fila && p.tipo === 'envio') || p.travado ? (
            <div className="mt-2 flex gap-2">
              {!p.na_fila && p.tipo === 'envio' && <span className={`${BADGE} bg-red-100 text-red-700`}>não está mais na fila de saída</span>}
              {p.travado && <span className={`${BADGE} bg-amber-100 text-amber-700`}>cliente travado ("segurar")</span>}
            </div>
          ) : null}
          {p.arquivos.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {p.arquivos.map((a) => a.existe ? (
                <button key={a.i} onClick={() => abrirArquivo(p, a)} className="flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50">
                  <FileText size={13} className="text-marca-500" /> {a.nome} <span className="text-[11px] text-slate-400">{tamanho(a.tamanho)}</span>
                </button>
              ) : <span key={a.i} className="text-[12px] text-slate-400">📄 {a.nome} — o arquivo não está mais na pasta</span>)}
            </div>
          )}
          {p.textos.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[12px] text-slate-500">Mensagem que o cliente vai receber</summary>
              <div className="mt-1.5 whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-2.5 text-[13px] text-slate-700">{p.textos.join('\n\n')}</div>
            </details>
          )}
        </div>
      ))}

      <div className="rounded border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="font-semibold text-slate-800">Respondidos por último</h3>
          <p className="text-slate-500">Os 40 últimos, pelo Obrigô, pelo painel ou pelo grupo do WhatsApp.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px]">
            <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-[12px] font-semibold text-marca-600">
              <th className="px-4 py-2">Nº</th><th className="px-4 py-2">Envio</th><th className="px-4 py-2">Resposta</th><th className="px-4 py-2">Por</th><th className="px-4 py-2">Quando</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {!dados ? <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">{erro ? '—' : 'Carregando…'}</td></tr>
                : rec.length === 0 ? <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">Nada respondido ainda.</td></tr>
                : rec.map((p) => (
                  <tr key={`${p.n}-${p.em}`}>
                    <td className="px-4 py-2 text-slate-600">{p.n}</td>
                    <td className="px-4 py-2 text-slate-700">{p.resumo}</td>
                    <td className="px-4 py-2"><span className={`${BADGE} ${p.status === 'aprovado' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{p.status === 'aprovado' ? 'Aprovado' : 'Não enviado'}</span></td>
                    <td className="px-4 py-2 text-slate-600">{p.por || '—'}</td>
                    <td className="px-4 py-2 text-slate-500">{quando(p.em)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
