// Acessórias › Administrativo › Notas fiscais (13/11/2026, usuário): "uma ferramenta no Obrigô que entenda quando o cliente pagou,
// pela ferramenta de faturamento e cobranças, e emita a nota fiscal de serviço" — só clientes da ATUAN, automático.
// Quem emite é o Asaas (módulo de Notas Fiscais da conta); a ligação com a prefeitura é configurada no painel do Asaas.
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, FileText, Loader2, RefreshCw, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui';
import { erroMsg } from '../societario/modais';

interface Config { ativo: boolean; inicio: string | null; servico_id: string | null; servico_codigo: string | null; servico_nome: string | null; iss: number | null; descricao: string; observacoes: string | null; atualizado_por: string | null }
interface Nota { asaas_payment_id: string; cliente: string | null; competencia: string | null; valor: string | number | null; status: string; numero: string | null; pdf_url: string | null; erro: string | null; origem: string | null; criado_em: string }
interface SemNota { asaas_payment_id: string; cliente: string | null; competencia: string | null; valor: string | number | null; pago_em: string | null }
interface Dados { config: Config; notas: Nota[]; semNota: SemNota[]; podeConfigurar: boolean }
interface Situacao { configurado: boolean; detalhes: Record<string, unknown>; erro?: string }
interface Servico { id: string; description: string; issTax?: number }

const BADGE = 'inline-block rounded px-2 py-0.5 text-[11px] font-semibold';
const STATUS: Record<string, [string, string]> = {
  AUTHORIZED: ['Emitida', 'bg-emerald-100 text-emerald-700'],
  SCHEDULED: ['Agendada', 'bg-sky-100 text-sky-700'],
  SYNCHRONIZED: ['Na prefeitura', 'bg-sky-100 text-sky-700'],
  PENDENTE: ['Enviando', 'bg-sky-100 text-sky-700'],
  PROCESSING_CANCELLATION: ['Cancelando', 'bg-amber-100 text-amber-700'],
  CANCELED: ['Cancelada', 'bg-slate-200 text-slate-600'],
  ERROR: ['Erro', 'bg-red-100 text-red-700'],
  AGUARDANDO_CONFIG: ['Falta configurar', 'bg-amber-100 text-amber-700'],
};
const real = (v: unknown) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const data = (v: string | null) => (v ? new Date(v).toLocaleDateString('pt-BR') : '—');
const mesRef = (comp: string | null) => {
  if (!comp) return '—';
  const d = new Date(comp); d.setUTCMonth(d.getUTCMonth() - 1); // honorário cobra o mês anterior ao vencimento
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};

export default function NotasFiscais() {
  const toast = useToast();
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sit, setSit] = useState<Situacao | null>(null);
  const [cfg, setCfg] = useState<Partial<Config>>({});
  const [busca, setBusca] = useState('contabil');
  const [servicos, setServicos] = useState<Servico[] | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try { const r = await api.get<Dados>('/atuan/nfse'); setD(r); setCfg(r.config); setErro(null); }
    catch (e) { setErro(erroMsg(e)); }
  }, []);
  const verSituacao = useCallback(async () => {
    try { setSit(await api.post<Situacao>('/atuan/nfse/acao', { acao: 'situacao' })); }
    catch (e) { setSit({ configurado: false, detalhes: {}, erro: erroMsg(e) }); }
  }, []);
  useEffect(() => { carregar(); verSituacao(); const t = setInterval(carregar, 60000); return () => clearInterval(t); }, [carregar, verSituacao]);

  async function buscarServicos() {
    setOcupado('busca');
    try { setServicos(await api.post<Servico[]>('/atuan/nfse/acao', { acao: 'servicos', busca })); }
    catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); }
  }
  async function salvar(ativo?: boolean) {
    setOcupado('config');
    try {
      await api.post('/atuan/nfse/acao', { acao: 'config', config: {
        ativo: ativo ?? cfg.ativo, servico_id: cfg.servico_id || null, servico_codigo: cfg.servico_codigo || null,
        servico_nome: cfg.servico_nome || null, iss: cfg.iss == null || (cfg.iss as unknown) === '' ? null : Number(cfg.iss),
        descricao: cfg.descricao || undefined, observacoes: cfg.observacoes || null,
      } });
      toast('ok', ativo === true ? 'Emissão automática ligada.' : ativo === false ? 'Emissão automática desligada.' : 'Configuração salva.');
      carregar();
    } catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); }
  }
  async function emitir(paymentId: string, cliente: string | null) {
    if (!confirm(`Emitir agora a nota fiscal do pagamento de ${cliente || 'cliente'}?`)) return;
    setOcupado(paymentId);
    try {
      const r = await api.post<{ status?: string; erro?: string; jaExistia?: boolean }>('/atuan/nfse/acao', { acao: 'emitir', paymentId });
      toast(r?.status === 'ERROR' ? 'erro' : 'ok', r?.erro || (r?.jaExistia ? 'Esse pagamento já tem nota.' : 'Nota enviada para emissão.'));
      carregar();
    } catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); }
  }

  const pode = !!d?.podeConfigurar;
  const campo = 'w-full rounded border border-slate-300 px-2 py-1.5 text-[13px] disabled:bg-slate-50';
  return (
    <div className="-m-6 min-h-full space-y-3 bg-fundo p-5 text-[13px]">
      <div className="rounded border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-800">Notas fiscais de serviço — clientes da Atuan</h1>
            <p className="text-slate-500">Quando o cliente paga o honorário (Asaas), a nota é emitida sozinha pelo Asaas e aparece aqui com o PDF.</p>
          </div>
          <button onClick={() => { carregar(); verSituacao(); }} className="flex items-center gap-2 rounded border border-slate-300 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={14} /> Atualizar</button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {erro ? <span className={`${BADGE} bg-red-100 text-red-700`}>{erro}</span>
            : !d ? <span className="text-slate-400">Carregando…</span>
            : d.config.ativo ? <span className={`${BADGE} bg-emerald-100 text-emerald-700`}>Emissão automática LIGADA desde {data(d.config.inicio)}</span>
            : <span className={`${BADGE} bg-amber-100 text-amber-700`}>Emissão automática desligada</span>}
          {sit && (sit.erro ? <span className={`${BADGE} bg-red-100 text-red-700`}>Asaas: {sit.erro}</span>
            : sit.configurado ? <span className={`${BADGE} bg-emerald-100 text-emerald-700`}>Asaas pronto para emitir (inscrição municipal {String(sit.detalhes.inscricaoMunicipal)})</span>
            : <span className={`${BADGE} bg-red-100 text-red-700`}>Asaas: módulo de notas fiscais ainda não configurado (Asaas › Notas Fiscais › Configurações)</span>)}
        </div>
      </div>

      <div className="rounded border border-slate-200 bg-white p-4">
        <h2 className="mb-2 font-semibold text-slate-700">Configuração {pode ? '' : '(só administrador altera)'}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="text-[12px] text-slate-500">Serviço municipal (procure na lista da prefeitura pelo Asaas)</label>
            <div className="flex gap-2">
              <input className={campo} value={busca} onChange={(e) => setBusca(e.target.value)} disabled={!pode} placeholder="ex.: contabilidade" />
              <button onClick={buscarServicos} disabled={!pode || ocupado === 'busca'} className="flex items-center gap-1 rounded border border-slate-300 px-3 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                {ocupado === 'busca' ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Buscar
              </button>
            </div>
            {servicos && (
              <div className="mt-1 max-h-48 overflow-auto rounded border border-slate-200">
                {servicos.length === 0 ? <p className="p-2 text-slate-400">Nenhum serviço encontrado (a prefeitura pode não usar lista; informe o código abaixo).</p>
                  : servicos.map((s) => (
                    <button key={s.id} onClick={() => { setCfg({ ...cfg, servico_id: s.id, servico_codigo: null, servico_nome: s.description, iss: s.issTax ?? cfg.iss ?? null }); setServicos(null); }}
                      className="block w-full border-b border-slate-100 p-2 text-left hover:bg-sky-50">{s.description}{s.issTax != null ? ` — ISS ${s.issTax}%` : ''}</button>
                  ))}
              </div>
            )}
            <p className="mt-1 text-[12px] text-slate-600">Escolhido: <b>{cfg.servico_nome || '—'}</b>{cfg.servico_id ? ' (lista do Asaas)' : ''}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[12px] text-slate-500">Ou código do serviço</label>
              <input className={campo} value={cfg.servico_codigo ?? ''} disabled={!pode} placeholder="ex.: 17.18"
                onChange={(e) => setCfg({ ...cfg, servico_codigo: e.target.value, servico_id: e.target.value ? null : cfg.servico_id })} />
            </div>
            <div>
              <label className="text-[12px] text-slate-500">ISS (%)</label>
              <input className={campo} type="number" step="0.01" value={cfg.iss ?? ''} disabled={!pode}
                onChange={(e) => setCfg({ ...cfg, iss: e.target.value === '' ? null : Number(e.target.value) })} />
            </div>
            <div className="col-span-2">
              <label className="text-[12px] text-slate-500">Nome do serviço (quando usar código)</label>
              <input className={campo} value={cfg.servico_nome ?? ''} disabled={!pode} onChange={(e) => setCfg({ ...cfg, servico_nome: e.target.value })} />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="text-[12px] text-slate-500">Descrição na nota ({'{competencia}'} vira o mês dos serviços, ex.: outubro/2026)</label>
            <input className={campo} value={cfg.descricao ?? ''} disabled={!pode} onChange={(e) => setCfg({ ...cfg, descricao: e.target.value })} />
          </div>
        </div>
        {pode && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => salvar()} disabled={ocupado === 'config'} className="rounded border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50">Salvar</button>
            {d?.config.ativo
              ? <button onClick={() => salvar(false)} disabled={ocupado === 'config'} className="rounded bg-status-danger px-3 py-1.5 font-medium text-white">Desligar emissão automática</button>
              : <button onClick={() => { if (confirm('Ligar a emissão automática?\n\nA partir de agora, todo pagamento recebido de cliente da Atuan vira nota fiscal sozinho. Pagamentos antigos não.')) salvar(true); }}
                  disabled={ocupado === 'config'} className="flex items-center gap-1.5 rounded bg-status-ok px-3 py-1.5 font-medium text-white"><CheckCircle2 size={14} /> Ligar emissão automática</button>}
          </div>
        )}
      </div>

      <div className="rounded border border-slate-200 bg-white p-4">
        <h2 className="mb-2 font-semibold text-slate-700">Notas</h2>
        {!d?.notas.length ? <p className="text-slate-400">Nenhuma nota ainda.</p> : (
          <table className="w-full">
            <thead><tr className="text-left text-[12px] text-slate-500"><th className="py-1">Cliente</th><th>Serviços de</th><th>Valor</th><th>Situação</th><th>Nº</th><th /></tr></thead>
            <tbody>
              {d.notas.map((n) => {
                const [rot, cor] = STATUS[n.status] ?? [n.status, 'bg-slate-100 text-slate-600'];
                return (
                  <tr key={n.asaas_payment_id} className="border-t border-slate-100 align-top">
                    <td className="py-1.5">{n.cliente || '—'}{n.erro && <div className="text-[12px] text-red-600">{n.erro}</div>}</td>
                    <td>{mesRef(n.competencia)}</td><td>{real(n.valor)}</td>
                    <td><span className={`${BADGE} ${cor}`}>{rot}</span></td><td>{n.numero || '—'}</td>
                    <td className="text-right">
                      {n.pdf_url && <a href={n.pdf_url} target="_blank" rel="noreferrer" className="mr-2 inline-flex items-center gap-1 text-sky-700 hover:underline"><FileText size={13} /> PDF <ExternalLink size={11} /></a>}
                      {['ERROR', 'AGUARDANDO_CONFIG', 'CANCELED'].includes(n.status) && (
                        <button onClick={() => emitir(n.asaas_payment_id, n.cliente)} disabled={!!ocupado} className="rounded border border-slate-300 px-2 py-0.5 text-slate-600 hover:bg-slate-50">
                          {ocupado === n.asaas_payment_id ? <Loader2 size={12} className="animate-spin" /> : 'Tentar de novo'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="rounded border border-slate-200 bg-white p-4">
        <h2 className="mb-1 font-semibold text-slate-700">Pagamentos recebidos sem nota</h2>
        <p className="mb-2 text-slate-500">Pagamentos de antes de ligar a emissão automática. Emita um a um se precisar.</p>
        {!d?.semNota.length ? <p className="text-slate-400">Nenhum.</p> : (
          <table className="w-full">
            <thead><tr className="text-left text-[12px] text-slate-500"><th className="py-1">Cliente</th><th>Serviços de</th><th>Valor</th><th>Pago em</th><th /></tr></thead>
            <tbody>
              {d.semNota.map((p) => (
                <tr key={p.asaas_payment_id} className="border-t border-slate-100">
                  <td className="py-1.5">{p.cliente || '—'}</td><td>{mesRef(p.competencia)}</td><td>{real(p.valor)}</td><td>{data(p.pago_em)}</td>
                  <td className="text-right">
                    <button onClick={() => emitir(p.asaas_payment_id, p.cliente)} disabled={!!ocupado} className="rounded border border-slate-300 px-2 py-0.5 text-slate-600 hover:bg-slate-50">
                      {ocupado === p.asaas_payment_id ? <Loader2 size={12} className="animate-spin" /> : 'Emitir nota'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
