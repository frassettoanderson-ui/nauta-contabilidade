// Acessórias › Administrativo › Notas fiscais (13/11/2026, usuário): "uma ferramenta no Obrigô que entenda quando o cliente pagou,
// pela ferramenta de faturamento e cobranças, e emita a nota fiscal de serviço" — só clientes da ATUAN, automático.
// Quem emite é o Asaas (módulo de Notas Fiscais da conta); a ligação com a prefeitura é configurada no painel do Asaas.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Download, Eye, FileText, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui';
import { erroMsg } from '../societario/modais';

interface Config { ativo: boolean; aprovar: boolean; inicio: string | null; servico_id: string | null; servico_codigo: string | null; servico_nome: string | null; iss: number | null; descricao: string; observacoes: string | null; atualizado_por: string | null }
interface Nota { asaas_payment_id: string; cliente: string | null; cliente_id?: string | null; empresaId?: string | null; competencia: string | null; valor: string | number | null; status: string; numero: string | null; pdf_url: string | null; xml_url?: string | null; erro: string | null; origem: string | null; criado_em: string }
interface SemNota { asaas_payment_id: string; cliente: string | null; cliente_id?: string | null; empresaId?: string | null; competencia: string | null; valor: string | number | null; pago_em: string | null }
interface Dados { config: Config; notas: Nota[]; semNota: SemNota[]; podeConfigurar: boolean }
interface Situacao { configurado: boolean; detalhes: Record<string, unknown>; erro?: string }
interface Previa {
  prestador: { nome: string; cnpj: string; municipio: string };
  tomador: { nome: string; doc: string; email: string | null; endereco: string | null; bairro: string | null; cep: string | null; cidade: string | null };
  servico: { codigo: string | null; nome: string | null; nbs?: string | null; descricao: string };
  competencia: string | null; valor: number; iss: { aliquota: number | null; valor: number | null; retido: boolean; noSimples?: boolean };
  retencoes: string; liquido: number; avisos: string[];
}
interface Servico { id: string; description: string; issTax?: number }

const BADGE = 'inline-block rounded px-2 py-0.5 text-[11px] font-semibold';
const STATUS: Record<string, [string, string]> = {
  AUTHORIZED: ['Emitida', 'bg-emerald-100 text-emerald-700'],
  SCHEDULED: ['Agendada', 'bg-sky-100 text-sky-700'],
  SYNCHRONIZED: ['Na prefeitura', 'bg-sky-100 text-sky-700'],
  PENDENTE: ['Enviando', 'bg-sky-100 text-sky-700'],
  PREVIA: ['Prévia — conferir', 'bg-amber-100 text-amber-700'],
  DESCARTADA: ['Não emitida', 'bg-slate-200 text-slate-600'],
  PROCESSING_CANCELLATION: ['Cancelando', 'bg-amber-100 text-amber-700'],
  CANCELED: ['Cancelada', 'bg-slate-200 text-slate-600'],
  ERROR: ['Erro', 'bg-red-100 text-red-700'],
  AGUARDANDO_CONFIG: ['Falta configurar', 'bg-amber-100 text-amber-700'],
};
const docFmt = (d: string) => d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d || '—';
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
  const [prev, setPrev] = useState<{ id: string; dados: Previa } | null>(null);
  const [cad, setCad] = useState<Record<string, string | null> | null>(null);
  // 13/11/2026 (usuário): "o filtro sempre fixado na competência atual" — abre no mês dos serviços que está sendo cobrado agora
  // (honorário que vence neste mês = serviços do mês anterior; em novembro → 10/AAAA)
  const [comp, setComp] = useState(() => { const h = new Date(); h.setDate(1); h.setMonth(h.getMonth() - 1); return `${String(h.getMonth() + 1).padStart(2, '0')}/${h.getFullYear()}`; });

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
    if (!confirm(`Emitir agora a nota fiscal de ${cliente || 'cliente'}?\n\nDepois de emitida, só dá para cancelar.`)) return;
    setPrev(null);
    setOcupado(paymentId);
    try {
      const r = await api.post<{ status?: string; erro?: string; jaExistia?: boolean }>('/atuan/nfse/acao', { acao: 'emitir', paymentId });
      toast(r?.status === 'ERROR' ? 'erro' : 'ok', r?.erro || (r?.jaExistia ? 'Esse pagamento já tem nota.' : 'Nota enviada para emissão.'));
      carregar();
    } catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); }
  }

  const pendentes = () => [
    ...notas.filter((n) => ['PREVIA', 'ERROR', 'AGUARDANDO_CONFIG', 'CANCELED'].includes(n.status)).map((n) => n.asaas_payment_id),
    ...semNota.map((p) => p.asaas_payment_id),
  ];
  async function emitirTodas() {
    const ids = pendentes();
    if (!ids.length) { toast('ok', 'Nada para emitir.'); return; }
    if (!confirm(`Emitir ${ids.length} nota(s) fiscal(is)${comp ? ` da competência ${comp}` : ''}?\n\nElas saem uma de cada vez; a lista atualiza sozinha.`)) return;
    setOcupado('todas');
    try { const r = await api.post<{ iniciadas: number }>('/atuan/nfse/acao', { acao: 'emitir_todas', paymentIds: ids }); toast('ok', `${r?.iniciadas ?? ids.length} nota(s) enviadas para emissão.`); }
    catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); setTimeout(carregar, 15000); setTimeout(carregar, 45000); setTimeout(carregar, 90000); }
  }

  async function verPrevia(paymentId: string) {
    setOcupado(paymentId);
    try { setPrev({ id: paymentId, dados: await api.post<Previa>('/atuan/nfse/acao', { acao: 'previa', paymentId }) }); }
    catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); }
  }
  async function naoEmitir(paymentId: string) {
    if (!confirm('Não emitir esta nota?')) return;
    try { await api.post('/atuan/nfse/acao', { acao: 'descartar', paymentId }); setPrev(null); carregar(); }
    catch (e) { toast('erro', erroMsg(e)); }
  }
  async function abrirCadastro(clienteId?: string | null) {
    if (!clienteId) { toast('erro', 'Cliente sem cadastro no sistema.'); return; }
    try { setCad(await api.post<Record<string, string | null>>('/atuan/nfse/acao', { acao: 'cadastro', clienteId })); }
    catch (e) { toast('erro', erroMsg(e)); }
  }
  async function salvarCadastro() {
    if (!cad) return;
    setOcupado('cad');
    try {
      const { id, ...dados } = cad;
      await api.post('/atuan/nfse/acao', { acao: 'cadastro_salvar', clienteId: id, dados });
      toast('ok', 'Cadastro salvo. A nota usa estes dados.');
      setCad(null); carregar();
      if (prev) verPrevia(prev.id);
    } catch (e) { toast('erro', erroMsg(e)); } finally { setOcupado(null); }
  }
  const Cliente = ({ nome, clienteId }: { nome: string | null; clienteId?: string | null }) => clienteId
    ? <button onClick={() => abrirCadastro(clienteId)} title="Abrir o cadastro para corrigir" className="text-left font-medium text-marca-600 hover:underline">{nome || '—'}</button>
    : <span>{nome || '—'}</span>;

  const pode = !!d?.podeConfigurar;
  const competencias = [...new Set([...(d?.notas ?? []), ...(d?.semNota ?? [])].map((x) => mesRef(x.competencia)).filter((x) => x !== '—'))]
    .sort((a, b) => b.split('/').reverse().join('').localeCompare(a.split('/').reverse().join('')));
  const notas = (d?.notas ?? []).filter((n) => !comp || mesRef(n.competencia) === comp);
  const semNota = (d?.semNota ?? []).filter((n) => !comp || mesRef(n.competencia) === comp);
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
            : d.config.ativo && d.config.aprovar ? <span className={`${BADGE} bg-amber-100 text-amber-700`}>Pagamento recebido vira PRÉVIA — a nota só sai quando você clicar em Emitir</span>
            : d.config.ativo ? <span className={`${BADGE} bg-emerald-100 text-emerald-700`}>Emissão automática LIGADA desde {data(d.config.inicio)}</span>
            : <span className={`${BADGE} bg-amber-100 text-amber-700`}>Emissão automática desligada</span>}
          {sit && (sit.erro ? <span className={`${BADGE} bg-red-100 text-red-700`}>Asaas: {sit.erro}</span>
            : sit.configurado ? <span className={`${BADGE} bg-emerald-100 text-emerald-700`}>Asaas pronto para emitir (inscrição municipal {String(sit.detalhes.inscricaoMunicipal)} · série {String(sit.detalhes.serieRps ?? '—')} · próximo nº {String(sit.detalhes.proximoRps ?? '—')})</span>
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
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-700">Notas</h2>
          <div className="flex flex-wrap items-center gap-3">
          <button onClick={emitirTodas} disabled={!!ocupado} className="flex items-center gap-1.5 rounded bg-status-ok px-3 py-1.5 font-medium text-white disabled:opacity-50">
            {ocupado === 'todas' ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Emitir todas ({pendentes().length})
          </button>
          <label className="flex items-center gap-2 text-slate-600">Competência (serviços de):
            <select value={comp} onChange={(e) => setComp(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-[13px]">
              <option value="">Todas</option>
              {[...new Set([comp, ...competencias])].filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          </div>
        </div>
        {!notas.length ? <p className="text-slate-400">{comp ? 'Nenhuma nota nesta competência.' : 'Nenhuma nota ainda.'}</p> : (
          <table className="w-full">
            <thead><tr className="text-left text-[12px] text-slate-500"><th className="py-1">Cliente</th><th>Serviços de</th><th>Valor</th><th>Situação</th><th>Nº</th><th /><th className="text-right">Nota fiscal</th></tr></thead>
            <tbody>
              {notas.map((n) => {
                const [rot, cor] = STATUS[n.status] ?? [n.status, 'bg-slate-100 text-slate-600'];
                return (
                  <tr key={n.asaas_payment_id} className="border-t border-slate-100 align-top">
                    <td className="py-1.5"><Cliente nome={n.cliente} clienteId={n.cliente_id} />{n.erro && <div className="text-[12px] text-red-600">{n.erro}</div>}</td>
                    <td>{mesRef(n.competencia)}</td><td>{real(n.valor)}</td>
                    <td><span className={`${BADGE} ${cor}`}>{rot}</span></td><td>{n.numero || '—'}</td>
                    <td className="text-right">
                      {['PREVIA', 'ERROR', 'AGUARDANDO_CONFIG', 'CANCELED', 'DESCARTADA'].includes(n.status) && (
                        <>
                          <button onClick={() => emitir(n.asaas_payment_id, n.cliente)} disabled={!!ocupado} className="inline-flex items-center gap-1 rounded bg-status-ok px-2 py-0.5 font-medium text-white hover:opacity-90">
                            {ocupado === n.asaas_payment_id ? <Loader2 size={12} className="animate-spin" /> : <><CheckCircle2 size={12} /> Emitir</>}
                          </button>
                          <button onClick={() => verPrevia(n.asaas_payment_id)} disabled={!!ocupado} title="Ver prévia" className="ml-1 inline-flex items-center rounded border border-slate-300 px-1.5 py-0.5 text-slate-500 hover:bg-slate-50"><Eye size={12} /></button>
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-right">
                      {n.pdf_url ? (
                        <>
                          <a href={n.pdf_url} target="_blank" rel="noreferrer" download className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-0.5 font-medium text-white hover:opacity-90"><Download size={12} /> Baixar PDF</a>
                          {n.xml_url && <a href={n.xml_url} target="_blank" rel="noreferrer" download className="ml-1 inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-slate-600 hover:bg-slate-50"><FileText size={12} /> XML</a>}
                        </>
                      ) : <span className="text-[12px] text-slate-400">ainda não emitida</span>}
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
        <p className="mb-2 text-slate-500">Pagamentos de antes de ligar a emissão automática. Emita um a um ou use "Emitir todas".</p>
        {!semNota.length ? <p className="text-slate-400">Nenhum.</p> : (
          <table className="w-full">
            <thead><tr className="text-left text-[12px] text-slate-500"><th className="py-1">Cliente</th><th>Serviços de</th><th>Valor</th><th>Pago em</th><th /></tr></thead>
            <tbody>
              {semNota.map((p) => (
                <tr key={p.asaas_payment_id} className="border-t border-slate-100">
                  <td className="py-1.5"><Cliente nome={p.cliente} clienteId={p.cliente_id} /></td><td>{mesRef(p.competencia)}</td><td>{real(p.valor)}</td><td>{data(p.pago_em)}</td>
                  <td className="text-right">
                    <button onClick={() => emitir(p.asaas_payment_id, p.cliente)} disabled={!!ocupado} className="inline-flex items-center gap-1 rounded bg-status-ok px-2 py-0.5 font-medium text-white hover:opacity-90">
                      {ocupado === p.asaas_payment_id ? <Loader2 size={12} className="animate-spin" /> : <><CheckCircle2 size={12} /> Emitir</>}
                    </button>
                    <button onClick={() => verPrevia(p.asaas_payment_id)} disabled={!!ocupado} title="Ver prévia" className="ml-1 inline-flex items-center rounded border border-slate-300 px-1.5 py-0.5 text-slate-500 hover:bg-slate-50"><Eye size={12} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {cad && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={() => setCad(null)}>
          <div className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-lg bg-white p-5 text-[13px]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold text-slate-800">Cadastro do cliente (tomador da nota)</h2><button onClick={() => setCad(null)}><X size={18} /></button></div>
            <p className="mb-3 text-slate-500">Empresa (CNPJ) usa os dados da empresa; pessoa física usa nome completo e CPF. Salvar atualiza o cadastro e a ficha do Obrigô.</p>
            <div className="grid grid-cols-2 gap-2">
              {([['emp_nome', 'Razão social', 2], ['emp_cnpj', 'CNPJ', 1], ['emp_email', 'E-mail da empresa', 1], ['emp_endereco', 'Endereço (rua, número, complemento)', 2],
                 ['emp_bairro', 'Bairro', 1], ['emp_cep', 'CEP', 1], ['emp_cidade_estado', 'Cidade/UF', 1], ['emp_fantasia', 'Nome fantasia', 1],
                 ['cli_nome_completo', 'Responsável / pessoa física — nome', 1], ['cli_cpf', 'CPF', 1]] as [string, string, number][]).map(([k, rot, col]) => (
                <div key={k} className={col === 2 ? 'col-span-2' : ''}>
                  <label className="text-[12px] text-slate-500">{rot}</label>
                  <input className={campo} value={cad[k] ?? ''} onChange={(e) => setCad({ ...cad, [k]: e.target.value })} />
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setCad(null)} className="rounded border border-slate-300 px-3 py-1.5 text-slate-600">Cancelar</button>
              <button onClick={salvarCadastro} disabled={ocupado === 'cad'} className="rounded bg-status-ok px-3 py-1.5 font-medium text-white disabled:opacity-50">{ocupado === 'cad' ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </div>
        </div>
      )}
      {prev && (() => {
        const v = prev.dados; const nota = d?.notas.find((n) => n.asaas_payment_id === prev.id);
        const linha = (k: string, val: ReactNode) => <div className="flex justify-between gap-3 border-b border-slate-100 py-1"><span className="text-slate-500">{k}</span><span className="text-right font-medium text-slate-800">{val}</span></div>;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setPrev(null)}>
            <div className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-lg bg-white p-5 text-[13px]" onClick={(e) => e.stopPropagation()}>
              <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold text-slate-800">Prévia da nota fiscal de serviço</h2><button onClick={() => setPrev(null)}><X size={18} /></button></div>
              {v.avisos.length > 0 && <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-amber-800">{v.avisos.map((a) => <div key={a}>⚠️ {a}</div>)}</div>}
              <h3 className="mt-1 font-semibold text-slate-600">Prestador</h3>
              {linha('Nome', v.prestador.nome)}{linha('CNPJ', v.prestador.cnpj)}{linha('Município', v.prestador.municipio)}
              <h3 className="mt-3 font-semibold text-slate-600">Tomador (cliente) {(nota?.cliente_id || d?.semNota.find((x) => x.asaas_payment_id === prev.id)?.cliente_id) && <button onClick={() => abrirCadastro(nota?.cliente_id || d?.semNota.find((x) => x.asaas_payment_id === prev.id)?.cliente_id)} className="ml-2 text-[12px] font-normal text-marca-600 hover:underline">corrigir no cadastro</button>}</h3>
              {linha('Nome', v.tomador.nome || '—')}{linha('CNPJ/CPF', docFmt(v.tomador.doc))}{linha('E-mail', v.tomador.email || '—')}
              {linha('Endereço', [v.tomador.endereco, v.tomador.bairro].filter(Boolean).join(' — ') || '—')}{linha('CEP / Cidade', `${v.tomador.cep || '—'} · ${v.tomador.cidade || '—'}`)}
              <h3 className="mt-3 font-semibold text-slate-600">Serviço</h3>
              {linha('Código de tributação', `${v.servico.codigo || '—'} — ${v.servico.nome || ''}`)}{linha('Código NBS', v.servico.nbs || '—')}{linha('Descrição', v.servico.descricao)}{linha('Serviços de', v.competencia || '—')}
              <h3 className="mt-3 font-semibold text-slate-600">Valores</h3>
              {linha('Valor do serviço', real(v.valor))}
              {v.iss.noSimples ? linha('ISS', 'Apurado no Simples Nacional (DAS) — não retido') : linha(`ISS (${v.iss.aliquota ?? '—'}%) — não retido`, real(v.iss.valor))}
              {linha('Retenções', v.retencoes)}
              {linha('Valor líquido', real(v.liquido))}
              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => naoEmitir(prev.id)} className="rounded border border-slate-300 px-3 py-1.5 text-slate-600 hover:bg-slate-50">Não emitir</button>
                <button onClick={() => emitir(prev.id, v.tomador.nome)} disabled={!!ocupado || v.avisos.length > 0} title={v.avisos.length ? 'Corrija os avisos antes' : ''}
                  className="flex items-center gap-1.5 rounded bg-status-ok px-3 py-1.5 font-medium text-white disabled:opacity-50"><CheckCircle2 size={14} /> Emitir nota</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
