import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Heart, Search, Save, RotateCcw, Lock, Unlock, Pencil, Trash2, RefreshCw, Info, CalendarDays, ChevronDown,
  MapPin, MessageCircle, Tag as TagIcon, CheckSquare, Users, List, LayoutTemplate, CheckCircle2,
  MessagesSquare, Network, Paperclip, Plus, Smartphone, History, Mail, Check, X, Printer, Loader2, DollarSign,
} from 'lucide-react';
import { api, ApiError, getAccessToken, BASE } from '../../lib/api';
import { useAuth, temPermissao, useEhNauta } from '../../lib/auth';
import { Spinner, useToast, CampoSenha } from '../../components/ui';
import type {
  EmpresaDetalhe, Tag, Departamento, UsuarioBasico, GrupoEmpresa, TarefaAgendada, Regime, Contato, Filial,
} from '../../lib/tipos';
import { formatarIdent, formatarBytes, LABEL_TIPO_IDENT } from '../../lib/tipos';
import SecObrigacoes from './SecObrigacoes';
import { gerarFichaPdf } from '../../lib/fichaPdf';
import SecContratoSocios from './SecContratoSocios';
import { FileSignature, Download, ExternalLink } from 'lucide-react';
import { maskPhone } from '../../../lib/form-masks';

const INP = 'block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-700 outline-none focus:border-marca-400 focus:ring-1 focus:ring-marca-100';
const LBL = 'mb-1 block text-[13px] font-bold text-slate-700';

// As 12 secoes da ficha, na ordem/icones do original
type SecaoKey = 'endereco' | 'contrato' | 'comentarios' | 'tags' | 'processos' | 'contatos' | 'obrigacoes' | 'gruposEnvio' | 'tarefas' | 'recorrentes' | 'solicitacoes' | 'responsaveis' | 'anexos' | 'financeiro';
const SECOES: { key: SecaoKey; icon: typeof MapPin; titulo: string }[] = [
  { key: 'endereco', icon: MapPin, titulo: 'Endereco, atividade e imoveis' },
  { key: 'contrato', icon: FileSignature, titulo: 'Quadro societario' },
  { key: 'comentarios', icon: MessageCircle, titulo: 'Comentarios e anotacoes gerais' },
  { key: 'tags', icon: TagIcon, titulo: 'Tags da empresa' },
  { key: 'processos', icon: CheckSquare, titulo: 'Gestao de Processos' },
  { key: 'contatos', icon: Users, titulo: 'Contatos na empresa' },
  { key: 'obrigacoes', icon: List, titulo: 'Obrigacoes dessa empresa' },
  { key: 'gruposEnvio', icon: LayoutTemplate, titulo: 'Grupo de obrigacoes para envio de e-mails agrupados' },
  { key: 'tarefas', icon: CheckCircle2, titulo: 'Tarefas agendadas' },
  { key: 'recorrentes', icon: RefreshCw, titulo: 'Processos recorrentes dessa empresa' },
  { key: 'solicitacoes', icon: MessagesSquare, titulo: 'Solicitacoes App' },
  { key: 'responsaveis', icon: Network, titulo: 'Responsaveis pelos departamentos' },
  { key: 'anexos', icon: Paperclip, titulo: 'Arquivos anexos' },
  { key: 'financeiro', icon: DollarSign, titulo: 'Financeiro — pagamentos e acompanhamento' },
];

export default function EmpresaFicha() {
  const { id = '' } = useParams();
  const { sessao } = useAuth();
  const ehNauta = useEhNauta(); // Nauta: sem escolha de contabilidade (Atuan/Nauta)
  const toast = useToast();
  const navigate = useNavigate();
  const podeEditar = temPermissao(sessao, 'empresas_editar');
  const podeExcluir = temPermissao(sessao, 'empresas_excluir');

  const [empresa, setEmpresa] = useState<EmpresaDetalhe | null>(null);
  const [loading, setLoading] = useState(true);
  // Secoes abertas: persistidas em localStorage (repete a config na proxima empresa)
  const [abertas, setAbertas] = useState<Set<SecaoKey>>(() => {
    try { const raw = localStorage.getItem('goa.empresa.secoes'); if (raw) return new Set(JSON.parse(raw) as SecaoKey[]); } catch { /* ignore */ }
    return new Set(['endereco']);
  });
  const [tour, setTour] = useState(0); // 0 = fechado, 1..3 = passo do tour de ajuda

  // dados auxiliares
  const [regimes, setRegimes] = useState<Regime[]>([]);
  const [grupos, setGrupos] = useState<GrupoEmpresa[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [usuarios, setUsuarios] = useState<UsuarioBasico[]>([]);

  // form do topo
  const [salvando, setSalvando] = useState(false);
  const [cnpjDesbloqueado, setCnpjDesbloqueado] = useState(false);
  const [cnpjValor, setCnpjValor] = useState('');
  const [mostrarDatas, setMostrarDatas] = useState(false);
  const [infoApelido, setInfoApelido] = useState(false);
  const [recargaObrig, setRecargaObrig] = useState(0);
  const [form, setForm] = useState({
    razaoSocial: '', nomeFantasia: '', apelidoEcontinuo: '', grupoEmpresaId: '',
    honorario: '', regimeTributarioId: '', ativo: true,
    interesse: '', emAbertura: false, contabilidade: 'atuan',
    dataAbertura: '', dataEntrada: '', dataSaida: '',
  });
  const [tagIds, setTagIds] = useState<string[]>([]);

  function recarregar() {
    return api.get<EmpresaDetalhe>(`/empresas/${id}`).then((e) => {
      setEmpresa(e);
      setForm({
        razaoSocial: e.razaoSocial,
        nomeFantasia: e.nomeFantasia ?? '',
        apelidoEcontinuo: e.apelidoEcontinuo ?? '',
        grupoEmpresaId: e.grupoEmpresaId ?? '',
        honorario: e.honorario != null ? String(e.honorario) : '',
        regimeTributarioId: e.regimeTributarioId ?? '',
        ativo: e.ativo,
        interesse: e.interesse ?? '',
        emAbertura: !!e.emAbertura,
        contabilidade: (e.contabilidade as string) || 'atuan',
        dataAbertura: e.dataAbertura ? e.dataAbertura.slice(0, 10) : '',
        dataEntrada: e.dataEntrada ? e.dataEntrada.slice(0, 10) : '',
        dataSaida: e.dataSaida ? e.dataSaida.slice(0, 10) : '',
      });
      setCnpjValor(e.identificadores.find((i) => i.tipo === 'CNPJ')?.valor ?? '');
      setCnpjDesbloqueado(false);
      setTagIds(e.tags.map((t) => t.tag.id));
    }).catch((err) => toast('erro', err instanceof ApiError ? err.message : 'Erro'));
  }

  useEffect(() => {
    setLoading(true);
    recarregar().finally(() => setLoading(false));
    api.get<Regime[]>('/regimes').then(setRegimes).catch(() => undefined);
    api.get<GrupoEmpresa[]>('/grupos-empresa').then(setGrupos).catch(() => undefined);
    api.get<Tag[]>('/tags').then(setTags).catch(() => undefined);
    api.get<Departamento[]>('/departamentos').then(setDepartamentos).catch(() => undefined);
    api.get<UsuarioBasico[]>('/usuarios').then(setUsuarios).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function persist(n: Set<SecaoKey>) { try { localStorage.setItem('goa.empresa.secoes', JSON.stringify([...n])); } catch { /* ignore */ } }
  function toggle(k: SecaoKey) {
    setAbertas((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); persist(n); return n; });
  }
  function toggleTodas() {
    setAbertas((s) => { const n: Set<SecaoKey> = s.size >= SECOES.length ? new Set() : new Set(SECOES.map((x) => x.key)); persist(n); return n; });
  }
  function set<K extends keyof typeof form>(k: K, v: (typeof form)[K]) { setForm((f) => ({ ...f, [k]: v })); }

  // Trocar regime: aplica as obrigacoes do regime na hora (vinculos REGIME) e recarrega a secao Obrigacoes
  async function trocarRegime(regimeId: string) {
    set('regimeTributarioId', regimeId);
    if (!empresa) return;
    try {
      await api.put(`/empresa-obrigacoes/empresa/${empresa.id}/regime`, { regimeId: regimeId || null });
      setRecargaObrig((n) => n + 1);
      setAbertas((s) => new Set(s).add('obrigacoes'));
      toast('ok', regimeId ? 'Regime aplicado - obrigacoes vinculadas.' : 'Obrigacoes do regime removidas.');
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro ao aplicar regime.'); }
  }

  const isoOuNull = (d: string) => (d ? new Date(d + 'T00:00:00').toISOString() : null);

  async function salvar() {
    if (!empresa) return;
    setSalvando(true);
    try {
      await api.put(`/empresas/${empresa.id}`, {
        razaoSocial: form.razaoSocial,
        nomeFantasia: form.nomeFantasia || null,
        apelidoEcontinuo: form.apelidoEcontinuo || null,
        grupoEmpresaId: form.grupoEmpresaId || null,
        honorario: form.honorario === '' ? null : Number(form.honorario),
        regimeTributarioId: form.regimeTributarioId || null,
        ativo: form.ativo,
        interesse: form.interesse || null,
        emAbertura: form.emAbertura,
        contabilidade: form.contabilidade === 'nauta' ? 'nauta' : 'atuan',
        dataAbertura: isoOuNull(form.dataAbertura),
        dataEntrada: isoOuNull(form.dataEntrada),
        dataSaida: isoOuNull(form.dataSaida),
        tagIds,
      });
      // CNPJ (so se destravado e alterado)
      const cnpjAtual = empresa.identificadores.find((i) => i.tipo === 'CNPJ');
      if (cnpjDesbloqueado && cnpjValor.trim() && cnpjValor.trim() !== (cnpjAtual?.valor ?? '')) {
        if (cnpjAtual) await api.del(`/empresas/${empresa.id}/identificadores/${cnpjAtual.id}`);
        await api.post(`/empresas/${empresa.id}/identificadores`, { tipo: 'CNPJ', valor: cnpjValor.trim() });
      }
      toast('ok', 'Empresa salva.');
      recarregar();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro ao salvar.'); }
    finally { setSalvando(false); }
  }

  async function trocarId() {
    if (!empresa) return;
    const atual = empresa.numero != null ? String(empresa.numero) : '';
    const novo = prompt('Trocar ID da empresa:', atual);
    if (novo == null || novo.trim() === '' || novo.trim() === atual) return;
    const n = Number(novo);
    if (!Number.isInteger(n) || n < 0) return toast('erro', 'Informe um numero valido.');
    try { await api.put(`/empresas/${empresa.id}`, { numero: n }); toast('ok', 'ID trocado.'); recarregar(); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro ao trocar ID.'); }
  }

  // Gera o PDF de impressão com toda a ficha da empresa.
  const [imprimindo, setImprimindo] = useState(false);
  async function imprimirFicha() {
    if (!empresa) return;
    setImprimindo(true);
    try {
      const regimeNome = regimes.find((r) => r.id === empresa.regimeTributarioId)?.nome;
      const grupoNome = grupos.find((g) => g.id === empresa.grupoEmpresaId)?.nome;
      await gerarFichaPdf(empresa, { regimeNome, grupoNome });
    } catch (e) {
      toast('erro', e instanceof Error ? e.message : 'Falha ao gerar o PDF.');
    } finally {
      setImprimindo(false);
    }
  }

  // Reconsulta a Receita pelo CNPJ e atualiza os dados cadastrais desta empresa (ficha).
  const [atualizandoCnpj, setAtualizandoCnpj] = useState(false);
  async function atualizarCnpj() {
    if (!empresa) return;
    setAtualizandoCnpj(true);
    try {
      await api.post(`/empresas/${empresa.id}/atualizar-cnpj`);
      await recarregar();
      toast('ok', 'Dados atualizados pela Receita.');
    } catch (e) {
      toast('erro', e instanceof ApiError ? e.message : 'Não foi possível atualizar pela Receita.');
    } finally {
      setAtualizandoCnpj(false);
    }
  }

  // Consulta de optantes (Simples Nacional / SIMEI) pelo CNPJ: grava opção, desde e saída na ficha.
  const [consultandoSimples, setConsultandoSimples] = useState(false);
  async function consultarSimples() {
    if (!empresa) return;
    setConsultandoSimples(true);
    try {
      const r = await api.post<{ simplesOptante: string | null; simeiOptante: string | null; simplesDesde?: string | null }>(`/sitfiscal/receita/${empresa.id}`);
      await recarregar();
      const sn = r.simplesOptante === 'sim' ? `optante do Simples${r.simplesDesde ? ` desde ${r.simplesDesde}` : ''}` : r.simplesOptante === 'nao' ? 'não optante do Simples' : 'Simples sem resposta';
      toast('ok', `Consulta de optantes: ${sn}${r.simeiOptante === 'sim' ? ' · SIMEI (MEI)' : ''}.`);
    } catch (e) {
      toast('erro', e instanceof ApiError ? e.message : 'Não foi possível consultar os optantes do Simples.');
    } finally {
      setConsultandoSimples(false);
    }
  }

  // Volta para a tela anterior (lista de Empresas OU lista de Onboarding, conforme de onde veio).
  function voltar() {
    if (typeof window !== 'undefined' && window.history.length > 1) navigate(-1);
    else navigate('/empresas');
  }

  async function excluir() {
    if (!empresa || !podeExcluir) return;
    if (!confirm(`Excluir a empresa "${empresa.razaoSocial}"? Acao irreversivel.`)) return;
    try {
      await api.del(`/empresas/${empresa.id}?confirmacao=${encodeURIComponent(empresa.razaoSocial)}`);
      toast('ok', 'Empresa excluida.');
      navigate('/empresas');
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro ao excluir.'); }
  }

  if (loading) return <Spinner />;
  if (!empresa) return <div className="p-6 text-slate-400">Empresa nao encontrada.</div>;

  const cnpj = empresa.identificadores.find((i) => i.tipo === 'CNPJ');
  const cnpjFmt = cnpj ? formatarIdent('CNPJ', cnpj.valor) : '';

  return (
    <div className="-m-6 min-h-full bg-fundo p-4 text-[13px]">
      {/* breadcrumb */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-slate-500">
          <Heart size={16} className="text-slate-400" /><span className="text-slate-300">&rsaquo;</span>
          <span>Empresas</span><span className="text-slate-300">&rsaquo;</span>
          <span className="text-slate-700">Cadastro de empresa cliente do escritorio</span>
        </div>
        <div className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-slate-400"><Search size={13} /><span className="text-[12px]">Central de ajuda</span></div>
      </div>

      {/* Linha 1: CNPJ / Regime / Grupo / ID (honorário foi para o Financeiro) */}
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-[1.4fr_1.2fr_1fr_0.7fr]">
        <div>
          <div className="flex items-center gap-2"><label className={LBL}>CNPJ / CPF / CAEPF</label>
            {podeEditar && <button title={cnpjDesbloqueado ? 'Bloquear campo do CNPJ' : 'Desbloquear campo do CNPJ'} onClick={() => setCnpjDesbloqueado((v) => !v)}>{cnpjDesbloqueado ? <Unlock size={14} className="text-status-ok" /> : <Lock size={14} className="text-amber-500" />}</button>}
            {podeEditar && <button title="Atualizar dados pelo Cartão CNPJ (Receita)" onClick={atualizarCnpj} disabled={atualizandoCnpj} className="text-marca-500 hover:text-marca-700 disabled:opacity-50">{atualizandoCnpj ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button>}
            {podeEditar && <button title="Consultar Optantes do Simples Nacional / SIMEI" onClick={consultarSimples} disabled={consultandoSimples} className="flex items-center gap-0.5 rounded border border-marca-200 px-1 text-[10px] font-bold leading-4 text-marca-600 hover:bg-marca-50 disabled:opacity-50">{consultandoSimples ? <Loader2 size={11} className="animate-spin" /> : <Search size={11} />}SN</button>}
          </div>
          <input className={`${INP} ${cnpjDesbloqueado ? '' : 'bg-slate-100'}`} value={cnpjDesbloqueado ? cnpjValor : cnpjFmt} readOnly={!cnpjDesbloqueado} onChange={(e) => setCnpjValor(e.target.value)} placeholder="Sem identificador" />
          {(() => {
            const sx = empresa as unknown as { simplesOptante?: string | null; simplesDesde?: string | null; simplesSaida?: string | null; simeiOptante?: string | null; simeiDesde?: string | null };
            if (!sx.simplesOptante && !sx.simeiOptante) return null;
            const sn = sx.simplesOptante === 'sim' ? `Optante do Simples${sx.simplesDesde ? ` desde ${sx.simplesDesde}` : ''}` : `Não optante do Simples${sx.simplesSaida ? ` (saiu em ${sx.simplesSaida})` : ''}`;
            return <p className={`mt-0.5 text-[11px] font-semibold ${sx.simplesOptante === 'sim' ? 'text-status-ok' : 'text-slate-500'}`}>{sn}{sx.simeiOptante === 'sim' ? ` · SIMEI${sx.simeiDesde ? ` desde ${sx.simeiDesde}` : ''}` : ''}</p>;
          })()}
        </div>
        <div>
          <div className="flex items-center gap-2"><label className={LBL}>Regime tributario</label>
            <button title="Cadastro de regimes" onClick={() => navigate('/obrigacoes/regimes')} className="text-marca-500 hover:text-marca-700"><Pencil size={13} /></button>
            {podeExcluir && <button title={`Deletar empresa ID [${empresa.numero ?? '-'}]`} onClick={excluir} className="ml-auto text-status-danger hover:text-red-700"><Trash2 size={14} /></button>}
          </div>
          <select className={INP} value={form.regimeTributarioId} disabled={!podeEditar} onChange={(e) => trocarRegime(e.target.value)}>
            <option value="">— Selecione —</option>
            {regimes.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
          </select>
        </div>
        <div>
          <div className="flex items-center gap-2"><label className={LBL}>Grupo de empresas</label>
            <button title="Cadastro de grupos" onClick={() => navigate('/empresas/grupos')} className="text-marca-500 hover:text-marca-700"><Pencil size={13} /></button>
          </div>
          <select className={INP} value={form.grupoEmpresaId} disabled={!podeEditar} onChange={(e) => set('grupoEmpresaId', e.target.value)}>
            <option value="">Geral</option>
            {grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
        </div>
        <div>
          <div className="flex items-center gap-2"><label className={LBL}>ID Empresa</label>
            {podeEditar && <button title="Trocar ID" onClick={trocarId} className="text-status-warn hover:text-amber-600"><RefreshCw size={13} /></button>}
          </div>
          <input className={`${INP} bg-slate-100`} value={empresa.numero ?? ''} readOnly />
        </div>
      </div>

      {/* Linha 2: Razao Social / Ativa / Nome Fantasia / Apelido */}
      <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-[1.6fr_0.6fr_1.2fr_1fr]">
        <div><label className={LBL}>Razao Social</label><input className={INP} value={form.razaoSocial} disabled={!podeEditar} onChange={(e) => set('razaoSocial', e.target.value)} /></div>
        <div>
          <div className="flex items-center gap-2"><label className={LBL}>Ativa?</label>
            <button title="Exibir/ocultar datas" onClick={() => setMostrarDatas((v) => !v)} className="text-status-danger hover:text-red-700"><CalendarDays size={13} /></button>
          </div>
          <select className={INP} value={form.ativo ? 'sim' : 'nao'} disabled={!podeEditar} onChange={(e) => {
            // 06/11/2026: inativar exclui as cobranças para frente no Asaas (ao salvar)
            if (e.target.value === 'nao' && empresa.ativo && !window.confirm('Ao salvar com "Ativa? Não", TODAS as cobranças para frente deste cliente serão excluídas (assinatura e boletos ainda não vencidos). As já vencidas continuam. Confirmar?')) return;
            set('ativo', e.target.value === 'sim');
          }}><option value="sim">Sim</option><option value="nao">Nao</option></select>
        </div>
        <div><label className={LBL}>Nome Fantasia</label><input className={INP} value={form.nomeFantasia} disabled={!podeEditar} onChange={(e) => set('nomeFantasia', e.target.value)} /></div>
        <div>
          <div className="flex items-center gap-2"><label className={LBL}>Apelido e-Continuo</label>
            <button title="Sobre o apelido e-Continuo" onClick={() => setInfoApelido(true)} className="text-marca-400 hover:text-marca-600"><Info size={13} /></button>
          </div>
          <input className={INP} value={form.apelidoEcontinuo} disabled={!podeEditar} onChange={(e) => set('apelidoEcontinuo', e.target.value)} />
        </div>
      </div>

      {/* Linha 3: Tipo de contrato / Em abertura / Contabilidade */}
      <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-[1.6fr_0.6fr_1.2fr_1fr]">
        <div><label className={LBL}>Tipo de contrato</label>
          <select className={INP} value={form.interesse} disabled={!podeEditar} onChange={(e) => set('interesse', e.target.value)}>
            <option value="">—</option>{INTERESSES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
        <div><label className={LBL}>Em abertura?</label>
          <select className={INP} value={form.emAbertura ? 'sim' : 'nao'} disabled={!podeEditar} onChange={(e) => set('emAbertura', e.target.value === 'sim')}><option value="nao">Nao</option><option value="sim">Sim</option></select>
        </div>
        {!ehNauta && <div><label className={LBL}>Contabilidade</label>
          <select className={INP} value={form.contabilidade} disabled={!podeEditar} onChange={(e) => set('contabilidade', e.target.value)}>
            <option value="atuan">Atuan Digital</option>
            <option value="nauta">Nauta Contabilidade</option>
          </select>
          {form.contabilidade === 'nauta' && <p className="mt-1 text-[11px] text-status-warn">Fora da cobrança automática (controle manual).</p>}
        </div>}
      </div>

      {/* Datas (exibir/ocultar pelo calendario em Ativa?) */}
      {mostrarDatas && (
        <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 rounded bg-white p-3 shadow-sm md:grid-cols-3">
          <div><label className={LBL}>Data abertura</label><input type="date" className={INP} value={form.dataAbertura} disabled={!podeEditar} onChange={(e) => set('dataAbertura', e.target.value)} /></div>
          <div><label className={LBL}>Cliente desde</label><input type="date" className={INP} value={form.dataEntrada} disabled={!podeEditar} onChange={(e) => set('dataEntrada', e.target.value)} /></div>
          <div><label className={LBL}>Cliente ate</label><input type="date" className={INP} value={form.dataSaida} disabled={!podeEditar} onChange={(e) => set('dataSaida', e.target.value)} /></div>
        </div>
      )}

      {/* Faixa de icones + Salvar/Voltar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 flex items-center gap-2 text-[13px] text-slate-600">
            Selecione a secao desejada para exibir/ocultar:
            <button title="Ajuda" onClick={() => setTour(1)} className="grid h-4 w-4 place-items-center rounded-full border border-marca-400 text-[10px] text-marca-500 hover:bg-marca-50">?</button>
            <button title="Exibir/ocultar todas" onClick={toggleTodas} className="text-status-ok hover:text-emerald-600"><ChevronDown size={16} /></button>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {SECOES.map(({ key, icon: Icon, titulo }) => (
              <button key={key} title={titulo} onClick={() => toggle(key)} className={`transition-colors ${abertas.has(key) ? 'text-status-ok' : 'text-slate-400 hover:text-slate-600'}`}>
                <Icon size={20} />
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-slate-300" />
            <button title="Imprimir ficha completa (PDF)" onClick={imprimirFicha} disabled={imprimindo} className="text-marca-500 transition-colors hover:text-marca-700 disabled:opacity-50">
              {imprimindo ? <Loader2 size={20} className="animate-spin" /> : <Printer size={20} />}
            </button>
          </div>
        </div>
        <div className="flex gap-2">
          {empresa.dataEntrada && <span className="self-center text-[12px] font-bold text-slate-600">Cadastro: {new Date(empresa.dataEntrada).toLocaleDateString('pt-BR')}</span>}
          {podeEditar && <button onClick={salvar} disabled={salvando} className="flex items-center gap-2 rounded-md bg-status-ok px-6 py-2 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-50"><Save size={16} /> {salvando ? '...' : 'Salvar'}</button>}
          <button onClick={voltar} className="flex items-center gap-2 rounded-md bg-status-warn px-6 py-2 text-sm font-medium text-white hover:bg-amber-500"><RotateCcw size={16} /> Voltar</button>
        </div>
      </div>

      {/* Secoes colapsaveis */}
      <div className="mt-4 space-y-2">
        {SECOES.filter((s) => abertas.has(s.key)).map((s) => (
          <SecaoBox key={s.key} titulo={s.titulo} onFechar={() => toggle(s.key)}>
            <SecaoConteudo
              secao={s.key}
              empresa={empresa}
              podeEditar={podeEditar}
              tags={tags} tagIds={tagIds} setTagIds={setTagIds}
              departamentos={departamentos} usuarios={usuarios}
              onMudou={recarregar} recargaObrig={recargaObrig}
            />
          </SecaoBox>
        ))}
      </div>

      {/* Tour de ajuda das secoes (3 passos) */}
      {tour > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setTour(0)}>
          <div className="max-w-md rounded-lg bg-slate-700 p-5 text-[13px] text-slate-100 shadow-xl" onClick={(e) => e.stopPropagation()}>
            {tour === 1 && <p>Esse e o modo de navegacao nas secoes do cadastro das empresas. Agora as secoes ficarao totalmente ocultas quando estiverem fechadas e podem ser <span className="text-status-ok">exibidas</span>/<span className="text-status-danger">ocultas</span> atraves desses controles.</p>}
            {tour === 2 && <p>Para <span className="text-status-ok">exibir</span>/<span className="text-status-danger">ocultar</span> as secoes, basta clicar nos icones correspondentes. Para saber a qual secao o icone corresponde, basta parar o mouse em cima do controle que o nome aparecera.</p>}
            {tour === 3 && <p>Entao e so clicar nos icones dos controles para <span className="text-status-ok">exibir</span>/<span className="text-status-danger">ocultar</span> a secao desejada! E o mais legal: o Sistema ira <span className="text-marca-300">salvar a ultima opcao</span> que voce utilizou e repetira a configuracao na proxima vez que voce abrir um cadastro de empresa.</p>}
            <div className="mt-4 flex items-center justify-center gap-1 text-slate-400">
              {[1, 2, 3].map((n) => <span key={n} className={`h-2 w-2 rounded-full ${tour === n ? 'bg-white' : 'bg-slate-500'}`} />)}
            </div>
            <div className="mt-3 flex items-center justify-end gap-3">
              <button onClick={() => setTour(0)} className="text-[12px] text-slate-300 hover:text-white">Fechar</button>
              <button disabled={tour === 1} onClick={() => setTour((t) => t - 1)} className="text-[12px] text-slate-300 hover:text-white disabled:opacity-40">Anterior</button>
              {tour < 3
                ? <button onClick={() => setTour((t) => t + 1)} className="rounded border border-slate-400 px-3 py-1 text-[12px] hover:bg-slate-600">Proximo</button>
                : <button onClick={() => setTour(0)} className="rounded border border-slate-400 px-3 py-1 text-[12px] hover:bg-slate-600">OK, entendido</button>}
            </div>
          </div>
        </div>
      )}

      {/* Popup info do Apelido e-Continuo */}
      {infoApelido && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setInfoApelido(false)}>
          <div className="max-w-lg rounded-lg bg-white p-6 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <Info size={40} className="mx-auto mb-3 text-marca-400" />
            <p className="text-[14px] text-slate-600">No robo e-Continuo e (opcionalmente) salvo uma copia do arquivo localmente na maquina do usuario.</p>
            <p className="mt-3 text-[14px] text-slate-600">Essas copias sao organizadas em pastas com o ID dos clientes ou com o <span className="text-status-danger">apelido da empresa</span>.</p>
            <p className="mt-3 text-[14px] text-slate-600">Se deixar o apelido em branco, sera considerado o ID da empresa.</p>
            <button onClick={() => setInfoApelido(false)} className="mt-5 rounded bg-marca-500 px-6 py-1.5 text-sm font-medium text-white hover:bg-marca-600">OK</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Caixa colapsavel ----------
function SecaoBox({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: React.ReactNode }) {
  return (
    <div className="py-2">
      <button onClick={onFechar} className="mb-2 text-left text-[13px] font-bold text-slate-700">
        {titulo} <span className="font-normal text-status-danger">(clique para ocultar)</span>
      </button>
      {children}
    </div>
  );
}

// ---------- Conteudo de cada secao ----------
function SecaoConteudo(props: {
  secao: SecaoKey; empresa: EmpresaDetalhe; podeEditar: boolean;
  tags: Tag[]; tagIds: string[]; setTagIds: React.Dispatch<React.SetStateAction<string[]>>;
  departamentos: Departamento[]; usuarios: UsuarioBasico[]; onMudou: () => void; recargaObrig: number;
}) {
  const { secao, empresa, podeEditar, tags, tagIds, setTagIds, departamentos, usuarios, onMudou, recargaObrig } = props;
  switch (secao) {
    case 'endereco': return <SecEndereco empresa={empresa} podeEditar={podeEditar} onMudou={onMudou} />;
    case 'contrato': return <SecContratoSocios empresa={empresa} podeEditar={podeEditar} onMudou={onMudou} />;
    case 'comentarios': return <SecComentarios empresa={empresa} departamentos={departamentos} onMudou={onMudou} />;
    case 'tags': return <SecTags tags={tags} tagIds={tagIds} setTagIds={setTagIds} />;
    case 'contatos': return <SecContatos empresa={empresa} podeEditar={podeEditar} onMudou={onMudou} />;
    case 'obrigacoes': return <SecObrigacoes key={recargaObrig} empresaId={empresa.id} empresaNumero={empresa.numero} />;
    case 'tarefas': return <SecTarefas empresa={empresa} departamentos={departamentos} />;
    case 'responsaveis': return <SecResponsaveis empresa={empresa} departamentos={departamentos} usuarios={usuarios} podeEditar={podeEditar} onMudou={onMudou} />;
    case 'anexos': return <SecAnexos empresa={empresa} departamentos={departamentos} onMudou={onMudou} />;
    case 'financeiro': return <SecFinanceiro empresa={empresa} />;
    case 'gruposEnvio': return <SecGruposEnvio />;
    case 'recorrentes': return <SecRecorrentes empresa={empresa} usuarios={usuarios} podeEditar={podeEditar} />;
    case 'solicitacoes': return <SecSolicitacoes empresa={empresa} />;
    default: return <p className="text-[12px] text-slate-400">Em construcao (aguardando layout).</p>;
  }
}

// Mascaras de campo
const fmtCep = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };
const fmtFone = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (!d) return '';
  if (d.length <= 10) return d.replace(/^(\d{0,2})(\d{0,4})(\d{0,4}).*/, (_m, a, b, c) => [a && `(${a}`, a.length === 2 && ') ', b, c && `-${c}`].filter(Boolean).join(''));
  return d.replace(/^(\d{2})(\d{5})(\d{0,4}).*/, (_m, a, b, c) => `(${a}) ${b}${c ? `-${c}` : ''}`);
};
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const fmtCnpjF = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 14); return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2}).*/, (_m, a, b, c, e, f) => `${a}.${b}.${c}/${e}${f ? `-${f}` : ''}`); };
const fmtCpfF = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 11); return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{0,2}).*/, (_m, a, b, c, e) => `${a}.${b}.${c}${e ? `-${e}` : ''}`); };
const INTERESSES = ['Abrir minha empresa', 'Abrir MEI', 'Abrir sociedade unipessoal de advocacia', 'Trocar de contador', 'Deixar de ser MEI', 'BPO Financeiro', 'Contabilidade Eleitoral', 'Outro'];

interface IE { valor: string; data?: string | null; uf?: string | null }

// 1 - Endereco e inscricoes
function SecEndereco({ empresa, podeEditar, onMudou }: { empresa: EmpresaDetalhe; podeEditar: boolean; onMudou: () => void }) {
  const toast = useToast();
  const [salvando, setSalvando] = useState(false);
  const [f, setF] = useState({
    logradouro: empresa.logradouro ?? '', numeroEndereco: empresa.numeroEndereco ?? '', complemento: empresa.complemento ?? '',
    cep: empresa.cep ?? '', bairro: empresa.bairro ?? '', cidade: empresa.cidade ?? '', uf: empresa.uf ?? '', telefone: empresa.telefone ?? '',
    nire: empresa.nire ?? '', inscricaoMunicipal: empresa.inscricaoMunicipal ?? '', inscMunicipalData: empresa.inscMunicipalData ?? '', website: empresa.website ?? '',
    // Atividade, capital e imóvel (movidos da seção de contrato p/ o endereço da empresa)
    atividade: empresa.atividade ?? '', capitalSocial: empresa.capitalSocial != null ? String(empresa.capitalSocial) : '',
    inscricaoImobiliaria: empresa.inscricaoImobiliaria ?? '', areaOcupada: empresa.areaOcupada ?? '', areaEdificacao: empresa.areaEdificacao ?? '',
    proprietarioNome: empresa.proprietarioNome ?? '', proprietarioCpf: empresa.proprietarioCpf ?? '',
    usaGlp: empresa.usaGlp == null ? '' : (empresa.usaGlp ? 'sim' : 'nao'),
  });
  const [ieIsenta, setIeIsenta] = useState(empresa.ieIsenta);
  const [ies, setIes] = useState<IE[]>(empresa.inscricoesEstaduais ?? []);
  const [novaIe, setNovaIe] = useState<IE>({ valor: '', data: '', uf: '' });
  const [filiais, setFiliais] = useState<Filial[]>(empresa.filiais ?? []);
  const setFilial = (i: number, k: keyof Filial, v: string) => setFiliais((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const sf = (v: unknown) => (v == null ? '' : String(v));
  // Outros identificadores (reusa o sistema de identificadores, exceto CNPJ)
  const outros = empresa.identificadores.filter((i) => i.tipo !== 'CNPJ');
  const [novoIdent, setNovoIdent] = useState<{ tipo: string; valor: string }>({ tipo: 'CPF', valor: '' });

  function s<K extends keyof typeof f>(k: K, v: (typeof f)[K]) { setF((x) => ({ ...x, [k]: v })); }
  function addIe() { if (!novaIe.valor.trim()) return; setIes((a) => [...a, novaIe]); setNovaIe({ valor: '', data: '', uf: '' }); }
  function rmIe(idx: number) { setIes((a) => a.filter((_, i) => i !== idx)); }

  async function addIdent() {
    if (!novoIdent.valor.trim()) return;
    try { await api.post(`/empresas/${empresa.id}/identificadores`, { tipo: novoIdent.tipo, valor: novoIdent.valor.trim() }); setNovoIdent({ tipo: 'CPF', valor: '' }); toast('ok', 'Identificador adicionado.'); onMudou(); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  async function rmIdent(identId: string) { try { await api.del(`/empresas/${empresa.id}/identificadores/${identId}`); onMudou(); } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); } }

  async function salvar() {
    setSalvando(true);
    try {
      const { capitalSocial, usaGlp, ...rest } = f;
      await api.put(`/empresas/${empresa.id}`, {
        ...rest, ieIsenta, inscricoesEstaduais: ies,
        capitalSocial: capitalSocial === '' ? null : Number(capitalSocial),
        usaGlp: usaGlp === '' ? null : usaGlp === 'sim',
        filiais: filiais.filter((x) => sf(x.cnpj).trim() || sf(x.fantasia).trim()),
      });
      toast('ok', 'Endereço e dados da empresa salvos.'); onMudou();
    }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
    finally { setSalvando(false); }
  }

  return (
    <div className="space-y-3">
      {/* Linha 1: Endereco|Numero / Complemento / CEP / Inscricoes Estaduais */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr_1fr_1.6fr]">
        <div>
          <label className={LBL}>Endereco | Numero</label>
          <div className="flex gap-2"><input className={INP} value={f.logradouro} disabled={!podeEditar} onChange={(e) => s('logradouro', e.target.value)} /><input className={`${INP} w-20`} value={f.numeroEndereco} disabled={!podeEditar} onChange={(e) => s('numeroEndereco', e.target.value)} /></div>
        </div>
        <div><label className={LBL}>Complemento</label><input className={INP} value={f.complemento} disabled={!podeEditar} onChange={(e) => s('complemento', e.target.value)} /></div>
        <div><label className={LBL}>CEP</label><input className={INP} value={f.cep} disabled={!podeEditar} inputMode="numeric" placeholder="00000-000" onChange={(e) => s('cep', fmtCep(e.target.value))} /></div>
        <div>
          <div className="flex items-center justify-between"><label className={LBL}>Inscricoes Estaduais</label><label className="flex items-center gap-1 text-[12px] text-slate-500"><input type="checkbox" checked={ieIsenta} disabled={!podeEditar} onChange={(e) => setIeIsenta(e.target.checked)} /> Empresa isenta</label></div>
          <div className="flex gap-1">
            <input className={INP} placeholder="Inscricao Estadual" value={novaIe.valor} disabled={!podeEditar || ieIsenta} onChange={(e) => setNovaIe((x) => ({ ...x, valor: e.target.value }))} />
            <input type="date" className={`${INP} w-32`} value={novaIe.data ?? ''} disabled={!podeEditar || ieIsenta} onChange={(e) => setNovaIe((x) => ({ ...x, data: e.target.value }))} />
            <select className={`${INP} w-20`} value={novaIe.uf ?? ''} disabled={!podeEditar || ieIsenta} onChange={(e) => setNovaIe((x) => ({ ...x, uf: e.target.value }))}><option value="">UF</option>{UFS.map((u) => <option key={u} value={u}>{u}</option>)}</select>
            <button onClick={addIe} disabled={!podeEditar || ieIsenta} className="grid h-9 w-9 shrink-0 place-items-center rounded bg-marca-500 text-white hover:bg-marca-600 disabled:opacity-40"><Plus size={15} /></button>
          </div>
          {ies.map((ie, i) => (
            <div key={i} className="mt-1 flex items-center gap-2 text-[12px] text-slate-600"><button onClick={() => rmIe(i)} className="text-status-danger">×</button>{ie.valor}{ie.uf ? ` (${ie.uf})` : ''}{ie.data ? ` - ${ie.data}` : ''}</div>
          ))}
        </div>
      </div>

      {/* Linha 2: Bairro / Cidade|UF / NIRE / Outros identificadores */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.3fr_1.3fr_1fr_1.6fr]">
        <div><label className={LBL}>Bairro</label><input className={INP} value={f.bairro} disabled={!podeEditar} onChange={(e) => s('bairro', e.target.value)} /></div>
        <div>
          <label className={LBL}>Cidade | UF</label>
          <div className="flex gap-2"><input className={INP} value={f.cidade} disabled={!podeEditar} onChange={(e) => s('cidade', e.target.value)} /><input className={`${INP} w-16 text-center`} maxLength={2} value={f.uf} disabled={!podeEditar} onChange={(e) => s('uf', e.target.value.toUpperCase())} /></div>
        </div>
        <div><label className={LBL}>NIRE</label><input className={INP} value={f.nire} disabled={!podeEditar} onChange={(e) => s('nire', e.target.value)} /></div>
        <div>
          <label className={LBL}>Outros identificadores</label>
          <div className="flex gap-1">
            <select className={`${INP} w-24`} value={novoIdent.tipo} disabled={!podeEditar} onChange={(e) => setNovoIdent((x) => ({ ...x, tipo: e.target.value }))}><option value="CPF">CPF</option><option value="CEI">CEI</option><option value="CAEPF">CAEPF</option><option value="INSCRICAO_ESTADUAL">IE</option></select>
            <input className={INP} placeholder="Ex: CPF / CEI" value={novoIdent.valor} disabled={!podeEditar} onChange={(e) => setNovoIdent((x) => ({ ...x, valor: e.target.value }))} />
            <button onClick={addIdent} disabled={!podeEditar} className="grid h-9 w-9 shrink-0 place-items-center rounded bg-marca-500 text-white hover:bg-marca-600 disabled:opacity-40"><Plus size={15} /></button>
          </div>
          {outros.map((o) => (
            <div key={o.id} className="mt-1 flex items-center gap-2 text-[12px] text-slate-600"><button onClick={() => rmIdent(o.id)} className="text-status-danger">×</button>{LABEL_TIPO_IDENT[o.tipo]}: {formatarIdent(o.tipo, o.valor)}</div>
          ))}
        </div>
      </div>

      {/* Linha 3: Fone(s) / Website / Insc. Municipal */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.3fr_1.6fr_1fr]">
        <div><label className={LBL}>Fone(s)</label><input className={INP} value={f.telefone} disabled={!podeEditar} inputMode="tel" placeholder="(00) 00000-0000" onChange={(e) => s('telefone', fmtFone(e.target.value))} /></div>
        <div><label className={LBL}>Website da empresa</label><input className={INP} value={f.website} disabled={!podeEditar} placeholder="https://" onChange={(e) => s('website', e.target.value)} /></div>
        <div>
          <label className={LBL}>Insc. Municipal</label>
          <div className="flex gap-2"><input className={INP} placeholder="Numero" value={f.inscricaoMunicipal} disabled={!podeEditar} onChange={(e) => s('inscricaoMunicipal', e.target.value)} /><input type="date" className={`${INP} w-32`} value={f.inscMunicipalData} disabled={!podeEditar} onChange={(e) => s('inscMunicipalData', e.target.value)} /></div>
        </div>
      </div>

      {/* Atividade, capital e imóvel */}
      <div className="mt-1">
        <p className="mb-2 text-[12px] font-semibold text-marca-600">Atividade, capital e imóvel</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr_1fr_0.8fr]">
          <div><label className={LBL}>Atividade da empresa</label><input className={INP} disabled={!podeEditar} value={f.atividade} onChange={(e) => s('atividade', e.target.value)} /></div>
          <div><label className={LBL}>Capital social (R$)</label><input className={INP} disabled={!podeEditar} type="number" step="0.01" min={0} value={f.capitalSocial} onChange={(e) => s('capitalSocial', e.target.value)} /></div>
          <div><label className={LBL}>Inscrição imobiliária</label><input className={INP} disabled={!podeEditar} value={f.inscricaoImobiliaria} onChange={(e) => s('inscricaoImobiliaria', e.target.value)} /></div>
          <div><label className={LBL}>Usa gás GLP?</label>
            <select className={INP} disabled={!podeEditar} value={f.usaGlp} onChange={(e) => s('usaGlp', e.target.value)}><option value="">—</option><option value="sim">Sim</option><option value="nao">Não</option></select></div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_2fr_1fr]">
          <div><label className={LBL}>Área ocupada (m²)</label><input className={INP} disabled={!podeEditar} value={f.areaOcupada} onChange={(e) => s('areaOcupada', e.target.value)} /></div>
          <div><label className={LBL}>Área da edificação (m²)</label><input className={INP} disabled={!podeEditar} value={f.areaEdificacao} onChange={(e) => s('areaEdificacao', e.target.value)} /></div>
          <div><label className={LBL}>Proprietário do imóvel</label><input className={INP} disabled={!podeEditar} value={f.proprietarioNome} onChange={(e) => s('proprietarioNome', e.target.value)} /></div>
          <div><label className={LBL}>CPF do proprietário</label><input className={INP} disabled={!podeEditar} value={f.proprietarioCpf} onChange={(e) => s('proprietarioCpf', fmtCpfF(e.target.value))} /></div>
        </div>
      </div>

      {/* Filiais */}
      <div className="mt-1">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[12px] font-semibold text-marca-600">Filiais</p>
          {podeEditar && <button onClick={() => setFiliais((xs) => [...xs, { cnpj: '', fantasia: '', municipio: '', estado: '', telefone: '' }])} className="flex items-center gap-1 rounded bg-marca-500 px-3 py-1 text-[12px] font-medium text-white hover:bg-marca-600"><Plus size={13} /> Filial</button>}
        </div>
        {filiais.length === 0 && <p className="text-[12px] text-slate-400">Sem filiais.</p>}
        <div className="space-y-2">
          {filiais.map((x, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 md:grid-cols-[1.2fr_1.5fr_1.2fr_0.5fr_1fr_auto]">
              <input className={INP} disabled={!podeEditar} placeholder="CNPJ" value={sf(x.cnpj)} onChange={(e) => setFilial(i, 'cnpj', fmtCnpjF(e.target.value))} />
              <input className={INP} disabled={!podeEditar} placeholder="Nome fantasia" value={sf(x.fantasia)} onChange={(e) => setFilial(i, 'fantasia', e.target.value)} />
              <input className={INP} disabled={!podeEditar} placeholder="Município" value={sf(x.municipio)} onChange={(e) => setFilial(i, 'municipio', e.target.value)} />
              <input className={`${INP} text-center`} disabled={!podeEditar} placeholder="UF" maxLength={2} value={sf(x.estado)} onChange={(e) => setFilial(i, 'estado', e.target.value.toUpperCase())} />
              <input className={INP} disabled={!podeEditar} placeholder="Telefone" value={sf(x.telefone)} onChange={(e) => setFilial(i, 'telefone', e.target.value)} />
              {podeEditar && <button onClick={() => setFiliais((xs) => xs.filter((_, j) => j !== i))} className="text-status-danger hover:text-red-700" title="Remover"><Trash2 size={14} /></button>}
            </div>
          ))}
        </div>
      </div>

      {podeEditar && <button onClick={salvar} disabled={salvando} className="rounded bg-status-ok px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-50">{salvando ? '...' : 'Salvar'}</button>}
    </div>
  );
}

// 2 - Comentarios e anotacoes
export function SecComentarios({ empresa, departamentos, onMudou }: { empresa: EmpresaDetalhe; departamentos: Departamento[]; onMudou: () => void }) {
  const toast = useToast();
  const [busca, setBusca] = useState('');
  const [filtroDep, setFiltroDep] = useState('');
  const [novo, setNovo] = useState(false);
  const [texto, setTexto] = useState('');
  const [depNovo, setDepNovo] = useState('');
  async function adicionar() {
    if (!texto.trim()) return;
    try { await api.post(`/empresas/${empresa.id}/comentarios`, { texto, departamentoId: depNovo || null }); setTexto(''); setNovo(false); toast('ok', 'Comentario adicionado.'); onMudou(); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  const termo = busca.trim().toLowerCase();
  const lista = empresa.comentarios.filter((c) => (!termo || c.texto.toLowerCase().includes(termo)) && (!filtroDep || c.departamento?.nome === departamentos.find((d) => d.id === filtroDep)?.nome));
  return (
    <div className="space-y-3">
      {/* Condições negociadas no comercial (preenchidas na negociação do lead) — só leitura */}
      {empresa.negociacaoObs?.trim() && (
        <div className="rounded border border-marca-200 bg-marca-50 p-3">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-marca-600">Condições negociadas (comercial)</p>
          <p className="whitespace-pre-wrap text-[13px] text-slate-700">{empresa.negociacaoObs}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${INP} min-w-[240px] flex-1`} placeholder="Comentario/anotacao a procurar..." value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className={`${INP} w-auto`} value={filtroDep} onChange={(e) => setFiltroDep(e.target.value)}><option value="">Todos Dptos</option>{departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}</select>
        <button onClick={() => { setNovo((v) => !v); setDepNovo(filtroDep); }} className="flex items-center gap-2 rounded bg-marca-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-marca-600"><Plus size={15} /> Novo</button>
      </div>
      {novo && (
        <div className="flex flex-wrap items-end gap-2 rounded bg-fundo p-2">
          <textarea className={`${INP} min-w-[260px] flex-1`} rows={2} placeholder="Anotacao interna..." value={texto} onChange={(e) => setTexto(e.target.value)} />
          <select className={`${INP} w-auto`} value={depNovo} onChange={(e) => setDepNovo(e.target.value)}><option value="">Sem departamento</option>{departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}</select>
          <button onClick={adicionar} className="rounded bg-status-ok px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-600">Salvar</button>
        </div>
      )}
      <div className="space-y-1.5">
        {lista.map((c) => (
          <div key={c.id} className={`rounded px-3 py-2 ${'bg-fundo'}`}>
            <div className="mb-0.5 flex items-center gap-2 text-[11px] text-slate-400">
              {c.departamento && <span className="rounded px-1.5 py-0.5 text-white" style={{ background: c.departamento.cor }}>{c.departamento.nome}</span>}
              {new Date(c.createdAt).toLocaleString('pt-BR')}
            </div>
            <p className="whitespace-pre-wrap text-[13px] text-slate-700">{c.texto}</p>
          </div>
        ))}
        {lista.length === 0 && <p className="text-[12px] text-status-danger">Nenhum comentario.</p>}
      </div>
    </div>
  );
}

// 3 - Tags
function SecTags({ tags, tagIds, setTagIds }: { tags: Tag[]; tagIds: string[]; setTagIds: React.Dispatch<React.SetStateAction<string[]>> }) {
  const [txt, setTxt] = useState('');
  const [aberto, setAberto] = useState(false);
  const disp = tags.filter((t) => !tagIds.includes(t.id) && t.nome.toLowerCase().includes(txt.trim().toLowerCase()));
  return (
    <div className="relative">
      <p className="mb-1 text-[12px] text-slate-500">Alteracoes salvas ao clicar em Salvar no topo.</p>
      <div className="flex flex-wrap items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1.5">
        {tagIds.map((tid) => { const t = tags.find((x) => x.id === tid); return <span key={tid} className="inline-flex items-center gap-1 rounded bg-fundo px-2 py-0.5 text-[12px] text-slate-600"><button onClick={() => setTagIds((a) => a.filter((x) => x !== tid))} className="text-slate-400 hover:text-red-500">×</button>{t?.nome ?? tid}</span>; })}
        <input className="min-w-[120px] flex-1 text-[13px] outline-none" placeholder="Tag's..." value={txt} onChange={(e) => { setTxt(e.target.value); setAberto(true); }} onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 150)} />
      </div>
      {aberto && (
        <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded border border-slate-200 bg-white shadow-lg">
          {disp.map((t) => <button key={t.id} onMouseDown={() => { setTagIds((a) => [...a, t.id]); setTxt(''); }} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">{t.nome}</button>)}
          {disp.length === 0 && <div className="px-3 py-2 text-[12px] text-slate-400">Nenhuma tag.</div>}
        </div>
      )}
    </div>
  );
}

// 5 - Contatos (tabela inline com paineis: departamentos / acesso ao app)
const ICO_CT = 'grid h-9 w-10 shrink-0 place-items-center rounded text-white';
interface ObrigacaoBasica { id: string; nome: string }

export function SecContatos({ empresa, podeEditar, onMudou }: { empresa: EmpresaDetalhe; podeEditar: boolean; onMudou: () => void }) {
  const toast = useToast();
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [obrigacoes, setObrigacoes] = useState<ObrigacaoBasica[]>([]);
  useEffect(() => {
    api.get<Departamento[]>('/departamentos').then(setDepartamentos).catch(() => undefined);
    api.get<ObrigacaoBasica[]>('/obrigacoes').then(setObrigacoes).catch(() => undefined);
  }, []);

  // novo contato
  const [painelNovo, setPainelNovo] = useState<'none' | 'dep' | 'app'>('none');
  const [novo, setNovo] = useState({ nome: '', cargo: '', whatsapp: '', email: '', depIds: [] as string[], obrIds: [] as string[], appAtivo: false, senha: '' });
  useEffect(() => { if (departamentos.length && novo.depIds.length === 0) setNovo((n) => ({ ...n, depIds: departamentos.map((d) => d.id) })); }, [departamentos]);

  async function adicionar() {
    if (!novo.nome.trim()) return toast('erro', 'Informe o nome.');
    try {
      await api.post(`/empresas/${empresa.id}/contatos`, { nome: novo.nome, cargo: novo.cargo, whatsapp: novo.whatsapp, email: novo.email || null, departamentoIds: novo.depIds, obrigacaoIds: novo.obrIds });
      setNovo({ nome: '', cargo: '', whatsapp: '', email: '', depIds: departamentos.map((d) => d.id), obrIds: [], appAtivo: false, senha: '' });
      setPainelNovo('none'); toast('ok', 'Contato adicionado.'); onMudou();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }

  return (
    <div className="space-y-1.5">
      {/* Linha de novo contato */}
      {podeEditar && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <input className={`${INP} min-w-[160px] flex-1`} placeholder="Nome" value={novo.nome} onChange={(e) => setNovo((n) => ({ ...n, nome: e.target.value }))} />
            <input className={`${INP} min-w-[120px] flex-1`} placeholder="Cargo" value={novo.cargo} onChange={(e) => setNovo((n) => ({ ...n, cargo: e.target.value }))} />
            <input className={`${INP} min-w-[120px] flex-1`} placeholder="Celular" value={novo.whatsapp} onChange={(e) => setNovo((n) => ({ ...n, whatsapp: e.target.value }))} />
            <input className={`${INP} min-w-[160px] flex-1`} placeholder="E-Mail" value={novo.email} onChange={(e) => setNovo((n) => ({ ...n, email: e.target.value }))} />
            <button onClick={() => setPainelNovo((p) => (p === 'dep' ? 'none' : 'dep'))} className={`${ICO_CT} bg-roxo-500 hover:bg-roxo-600`} title="Selecionar departamentos"><Network size={15} /></button>
            <button onClick={() => setPainelNovo((p) => (p === 'app' ? 'none' : 'app'))} className={`${ICO_CT} bg-marca-400 hover:bg-marca-500`} title="Acesso ao App"><Smartphone size={15} /></button>
            <button onClick={adicionar} className="flex items-center gap-2 rounded bg-marca-500 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600"><Plus size={15} /> Adicionar</button>
          </div>
          {painelNovo === 'dep' && <PainelDepartamentos novo departamentos={departamentos} obrigacoes={obrigacoes} depIds={novo.depIds} setDepIds={(f) => setNovo((n) => ({ ...n, depIds: f(n.depIds) }))} obrIds={novo.obrIds} setObrIds={(f) => setNovo((n) => ({ ...n, obrIds: f(n.obrIds) }))} />}
          {painelNovo === 'app' && <PainelApp appAtivo={novo.appAtivo} setAppAtivo={(v) => setNovo((n) => ({ ...n, appAtivo: v }))} senha={novo.senha} setSenha={(v) => setNovo((n) => ({ ...n, senha: v }))} />}
        </>
      )}
      {/* Contatos existentes */}
      {empresa.contatos.map((c) => (
        <ContatoLinha key={c.id} empresaId={empresa.id} contato={c} departamentos={departamentos} obrigacoes={obrigacoes} podeEditar={podeEditar} onMudou={onMudou} />
      ))}
      {empresa.contatos.length === 0 && <p className="text-[12px] text-slate-400">Nenhum contato.</p>}
    </div>
  );
}

function ContatoLinha({ empresaId, contato, departamentos, obrigacoes, podeEditar, onMudou }: { empresaId: string; contato: Contato; departamentos: Departamento[]; obrigacoes: ObrigacaoBasica[]; podeEditar: boolean; onMudou: () => void }) {
  const toast = useToast();
  const [painel, setPainel] = useState<'none' | 'dep' | 'app'>('none');
  const [depIds, setDepIds] = useState<string[]>(contato.departamentoIds);
  const [obrIds, setObrIds] = useState<string[]>(contato.obrigacaoIds);
  const [appAtivo, setAppAtivo] = useState(contato.ativo);
  const [senha, setSenha] = useState('');
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ nome: contato.nome, cargo: contato.cargo ?? '', whatsapp: contato.whatsapp ?? '', email: contato.email ?? '' });

  async function salvarDeps(novDep: string[], novObr: string[]) {
    try { await api.put(`/empresas/${empresaId}/contatos/${contato.id}`, { nome: contato.nome, email: contato.email, whatsapp: contato.whatsapp, cargo: contato.cargo, departamentoIds: novDep, obrigacaoIds: novObr }); onMudou(); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  function abrirEdicao() { setForm({ nome: contato.nome, cargo: contato.cargo ?? '', whatsapp: contato.whatsapp ?? '', email: contato.email ?? '' }); setEditando(true); }
  async function salvarEdicao() {
    if (!form.nome.trim()) return toast('erro', 'Informe o nome.');
    try {
      await api.put(`/empresas/${empresaId}/contatos/${contato.id}`, { nome: form.nome.trim(), cargo: form.cargo || null, whatsapp: form.whatsapp || null, email: form.email || null, departamentoIds: depIds, obrigacaoIds: obrIds });
      setEditando(false); onMudou();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  async function remover() { if (!confirm('Remover este contato?')) return; try { await api.del(`/empresas/${empresaId}/contatos/${contato.id}`); onMudou(); } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); } }
  async function ativarAcesso() {
    try { const r = await api.post<{ email: string; senha: string }>(`/empresas/${empresaId}/contatos/${contato.id}/ativar-acesso`, {}); toast('ok', `Acesso ativado. Login: ${r.email} / senha: ${r.senha}`); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {editando ? <>
          <input className={`${INP} min-w-[160px] flex-1`} placeholder="Nome" value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} />
          <input className={`${INP} min-w-[120px] flex-1`} placeholder="Cargo" value={form.cargo} onChange={(e) => setForm((f) => ({ ...f, cargo: e.target.value }))} />
          <input className={`${INP} min-w-[120px] flex-1`} placeholder="WhatsApp" inputMode="tel" value={form.whatsapp} onChange={(e) => setForm((f) => ({ ...f, whatsapp: e.target.value }))} />
          <input className={`${INP} min-w-[160px] flex-1`} placeholder="E-mail" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          <button onClick={salvarEdicao} className={`${ICO_CT} bg-status-ok hover:bg-green-600`} title="Salvar"><Check size={15} /></button>
          <button onClick={() => setEditando(false)} className={`${ICO_CT} bg-slate-400 hover:bg-slate-500`} title="Cancelar"><X size={15} /></button>
        </> : <>
          <div className={`${INP} min-w-[160px] flex-1 truncate bg-fundo`} title={contato.nome}>{contato.nome}</div>
          <div className={`${INP} min-w-[120px] flex-1 truncate bg-fundo`} title={contato.cargo ?? ''}>{contato.cargo ?? ''}</div>
          <div className={`${INP} min-w-[120px] flex-1 truncate bg-fundo`} title={contato.whatsapp ?? ''}>{contato.whatsapp ?? ''}</div>
          <div className={`${INP} min-w-[160px] flex-1 truncate bg-fundo`} title={contato.email ?? ''}>{contato.email ?? ''}</div>
          <button onClick={() => setPainel((p) => (p === 'dep' ? 'none' : 'dep'))} className={`${ICO_CT} bg-roxo-500 hover:bg-roxo-600`} title="Selecionar departamentos"><Network size={15} /></button>
          <button onClick={() => setPainel((p) => (p === 'app' ? 'none' : 'app'))} className={`${ICO_CT} bg-marca-400 hover:bg-marca-500`} title="Acesso ao App"><Smartphone size={15} /></button>
          {podeEditar && <>
            <button onClick={abrirEdicao} className={`${ICO_CT} bg-status-warn hover:bg-amber-500`} title="Editar"><Pencil size={15} /></button>
            <button className={`${ICO_CT} bg-slate-400 hover:bg-slate-500`} title="Log's de alteracao do contato"><History size={15} /></button>
            <button onClick={remover} className={`${ICO_CT} bg-status-danger hover:bg-red-600`} title="Remover"><Trash2 size={15} /></button>
          </>}
        </>}
      </div>
      {painel === 'dep' && <PainelDepartamentos existente departamentos={departamentos} obrigacoes={obrigacoes}
        depIds={depIds} setDepIds={(f) => { setDepIds((cur) => { const nv = f(cur); salvarDeps(nv, obrIds); return nv; }); }}
        obrIds={obrIds} setObrIds={(f) => { setObrIds((cur) => { const nv = f(cur); salvarDeps(depIds, nv); return nv; }); }} />}
      {painel === 'app' && <PainelApp existente appAtivo={appAtivo} setAppAtivo={(v) => { setAppAtivo(v); if (v) ativarAcesso(); }} senha={senha} setSenha={setSenha} ultimoAcesso={null} />}
    </>
  );
}

// Painel roxo: departamentos permitidos + obrigacoes especificas
function PainelDepartamentos({ existente, departamentos, obrigacoes, depIds, setDepIds, obrIds, setObrIds }: {
  existente?: boolean; novo?: boolean; departamentos: Departamento[]; obrigacoes: ObrigacaoBasica[];
  depIds: string[]; setDepIds: (f: (cur: string[]) => string[]) => void;
  obrIds: string[]; setObrIds: (f: (cur: string[]) => string[]) => void;
}) {
  const [obrTxt, setObrTxt] = useState('');
  const [obrAberto, setObrAberto] = useState(false);
  const dispObr = obrigacoes.filter((o) => !obrIds.includes(o.id) && o.nome.toLowerCase().includes(obrTxt.trim().toLowerCase()));
  return (
    <div className="grid grid-cols-1 gap-3 py-2 md:grid-cols-[1fr_1.2fr]">
      <div>
        <div className="mb-1 flex items-center gap-2 text-[13px] text-slate-700">
          <span>&#8618; Departamentos permitidos</span>
          <button title="Marcar todos" onClick={() => setDepIds(() => departamentos.map((d) => d.id))} className="grid h-4 w-4 place-items-center rounded border border-status-ok text-[10px] text-status-ok">✓</button>
          <button title="Desmarcar todos" onClick={() => setDepIds(() => [])} className="grid h-4 w-4 place-items-center rounded border border-status-danger text-[10px] text-status-danger">×</button>:
        </div>
        <div className="space-y-0.5">
          {departamentos.map((d) => (
            <label key={d.id} className="flex items-center gap-2 text-[13px] text-slate-700"><input type="checkbox" checked={depIds.includes(d.id)} onChange={(e) => setDepIds((cur) => (e.target.checked ? [...cur, d.id] : cur.filter((x) => x !== d.id)))} />{d.nome}</label>
          ))}
        </div>
        <label className="mt-2 flex items-center gap-2 text-[13px] text-slate-700"><input type="checkbox" defaultChecked />Recebe e-mails ref. documentos postados</label>
        {existente && <button className="mt-1 flex items-center gap-1 text-[13px] font-medium text-slate-700"><Mail size={14} /> Checar block-list <Mail size={14} /></button>}
        {!existente && <label className="mt-2 flex items-center gap-2 text-[12px] text-status-danger"><input type="checkbox" />Trazer novos cadastros de contatos sempre com TODOS os departamentos selecionados</label>}
      </div>
      <div className="relative">
        <div className="flex flex-wrap items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1.5">
          {obrIds.map((oid) => { const o = obrigacoes.find((x) => x.id === oid); return <span key={oid} className="inline-flex items-center gap-1 rounded bg-fundo px-2 py-0.5 text-[12px] text-slate-600"><button onClick={() => setObrIds((c) => c.filter((x) => x !== oid))} className="text-slate-400 hover:text-red-500">×</button>{o?.nome ?? oid}</span>; })}
          <input className="min-w-[160px] flex-1 text-[13px] outline-none" placeholder="Permitir somente obrigacoes especificas..." value={obrTxt} onChange={(e) => { setObrTxt(e.target.value); setObrAberto(true); }} onFocus={() => setObrAberto(true)} onBlur={() => setTimeout(() => setObrAberto(false), 150)} />
        </div>
        {obrAberto && (
          <div className="absolute z-20 mt-1 max-h-52 w-full overflow-auto rounded border border-slate-200 bg-white shadow-lg">
            {dispObr.slice(0, 50).map((o) => <button key={o.id} onMouseDown={() => { setObrIds((c) => [...c, o.id]); setObrTxt(''); }} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">{o.nome}</button>)}
            {dispObr.length === 0 && <div className="px-3 py-2 text-[12px] text-slate-400">Nenhuma obrigacao.</div>}
          </div>
        )}
      </div>
    </div>
  );
}

// Painel azul: acesso ao app + senha + horarios
function PainelApp({ existente, appAtivo, setAppAtivo, senha, setSenha, ultimoAcesso }: {
  existente?: boolean; appAtivo: boolean; setAppAtivo: (v: boolean) => void; senha: string; setSenha: (v: string) => void; ultimoAcesso?: string | null;
}) {
  const HORAS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);
  const Periodo = ({ label }: { label: string }) => (
    <div>
      <label className={LBL}>{label}</label>
      <div className="flex gap-1">
        <select className={`${INP} w-20`} disabled><option>Sim</option><option>Nao</option></select>
        <select className={`${INP} w-24`} disabled>{['00:00', ...HORAS].map((h) => <option key={h}>{h}</option>)}</select>
        <select className={`${INP} w-24`} disabled>{['23:59', ...HORAS].map((h) => <option key={h}>{h}</option>)}</select>
      </div>
    </div>
  );
  return (
    <div className="space-y-2 py-2">
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="mb-1 block text-[13px] font-bold text-status-danger">Acesso ao App</label><select className={`${INP} w-32`} value={appAtivo ? 'ativo' : 'inativo'} onChange={(e) => setAppAtivo(e.target.value === 'ativo')}><option value="inativo">Inativo</option><option value="ativo">Ativo</option></select></div>
        <div><label className="mb-1 block text-[13px] font-bold text-status-danger">Senha</label><input className={`${INP} w-40`} placeholder="Senha" value={senha} onChange={(e) => setSenha(e.target.value)} /></div>
        {existente && <>
          <Periodo label="Acesso aos Domingos:" />
          <Periodo label="Segunda a Sexta-Feira:" />
          <Periodo label="Acesso aos Sabados:" />
        </>}
      </div>
      {existente && ultimoAcesso && <p className="text-[12px] font-medium text-status-danger">Ultimo acesso: {new Date(ultimoAcesso).toLocaleDateString('pt-BR')}</p>}
      {existente && <p className="text-[11px] text-slate-400">Horarios de acesso e ultimo acesso: em construcao (aguardando ajuste do modelo).</p>}
    </div>
  );
}

// 7 - Grupos para envio de obrigacoes (placeholder de tabela)
function SecGruposEnvio() {
  return (
    <div>
      <div className="flex items-center justify-between border-b border-slate-200 pb-1 text-[12px] font-bold text-slate-600">
        <span>Nome do grupo</span><span>Remetente</span>
        <button className="text-marca-500 hover:text-marca-700"><Plus size={16} /></button>
      </div>
      <p className="py-3 text-[12px] text-status-danger">Nenhum resultado encontrado.</p>
    </div>
  );
}

// 9 - Processos recorrentes dessa empresa
interface MatrizBasica { id: string; nome: string }
interface RecorrenteItem { id: string; matrizId: string; empresaId: string | null; tipoRecorrencia: string; config: { diasMes?: number[] }; matriz?: { nome: string } }
function SecRecorrentes({ empresa, usuarios, podeEditar }: { empresa: EmpresaDetalhe; usuarios: UsuarioBasico[]; podeEditar: boolean }) {
  const toast = useToast();
  const [matrizes, setMatrizes] = useState<MatrizBasica[]>([]);
  const [itens, setItens] = useState<RecorrenteItem[]>([]);
  const [matrizId, setMatrizId] = useState('');
  const [gestorId, setGestorId] = useState('');
  const [dia, setDia] = useState('');
  const [naoCriaMesAtual, setNaoCriaMesAtual] = useState('nao');
  function carregar() {
    api.get<RecorrenteItem[]>('/processos/recorrencias/lista').then((l) => setItens(l.filter((r) => r.empresaId === empresa.id))).catch(() => undefined);
  }
  useEffect(() => { api.get<MatrizBasica[]>('/matrizes').then(setMatrizes).catch(() => undefined); carregar(); }, [empresa.id]);
  async function adicionar() {
    if (!matrizId || !dia) return toast('erro', 'Selecione o processo e o dia do mes.');
    try {
      await api.post('/processos/recorrencias', { matrizId, empresaId: empresa.id, tipoRecorrencia: 'DIAS_MES', config: { diasMes: [Number(dia)] } });
      setMatrizId(''); setGestorId(''); setDia(''); toast('ok', 'Recorrencia adicionada.'); carregar();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  async function remover(rid: string) { if (!confirm('Remover recorrencia?')) return; try { await api.del(`/processos/recorrencias/${rid}`); carregar(); } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); } }
  return (
    <div className="space-y-2">
      {podeEditar && (
        <div className="flex flex-wrap items-center gap-1.5">
          <select className={`${INP} min-w-[200px] flex-1`} value={matrizId} onChange={(e) => setMatrizId(e.target.value)}><option value="">Processo...</option>{matrizes.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select>
          <select className={`${INP} min-w-[180px] flex-1`} value={gestorId} onChange={(e) => setGestorId(e.target.value)} title="Gestor do processo (em construcao)"><option value="">Gestor do processo...</option>{usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select>
          <select className={`${INP} w-auto`} value={dia} onChange={(e) => setDia(e.target.value)}><option value="">Dia do mes...</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}</select>
          <select className={`${INP} w-auto`} value={naoCriaMesAtual} onChange={(e) => setNaoCriaMesAtual(e.target.value)} title="Em construcao"><option value="nao">Nao cria no mes atual</option><option value="sim">Cria no mes atual</option></select>
          <button onClick={adicionar} className="flex items-center gap-2 rounded bg-marca-500 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600"><Plus size={15} /> Adicionar</button>
        </div>
      )}
      {itens.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-1.5">
          <div className={`${INP} min-w-[200px] flex-1 bg-fundo`}>{r.matriz?.nome ?? 'Processo'}</div>
          <div className={`${INP} w-auto bg-fundo`}>Dia {r.config?.diasMes?.join(', ') ?? '—'}</div>
          <button onClick={() => remover(r.id)} className="grid h-9 w-10 place-items-center rounded bg-status-danger text-white hover:bg-red-600"><Trash2 size={15} /></button>
        </div>
      ))}
      {itens.length === 0 && <p className="text-[12px] text-slate-400">Nenhum processo recorrente.</p>}
    </div>
  );
}

// 10 - Solicitacoes App
function SecSolicitacoes({ empresa }: { empresa: EmpresaDetalhe }) {
  const navigate = useNavigate();
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-slate-500">As solicitacoes enviadas pelo App/Area VIP desta empresa aparecem aqui.</p>
      <button onClick={() => navigate('/area-vip/solicitacoes')} className="rounded bg-marca-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-marca-600">Ver solicitacoes da empresa</button>
    </div>
  );
}

// 8 - Tarefas agendadas (Descricao / Tempo / Departamento / Dia / Mes / Ano / Lembrar)
const MESES_ABREV = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export function SecTarefas({ empresa, departamentos }: { empresa: EmpresaDetalhe; departamentos: Departamento[] }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [tarefas, setTarefas] = useState<TarefaAgendada[]>([]);
  const vazia = { titulo: '', tempo: '', departamentoId: '', dia: '', mes: '', ano: '0', lembrarDias: '' };
  const [nova, setNova] = useState({ ...vazia });
  function carregar() { api.get<TarefaAgendada[]>(`/empresas/${empresa.id}/tarefas`).then(setTarefas).catch(() => undefined); }
  useEffect(carregar, [empresa.id]);
  async function adicionar() {
    if (!nova.titulo.trim()) return toast('erro', 'Informe a descricao.');
    try {
      await api.post(`/empresas/${empresa.id}/tarefas`, {
        titulo: nova.titulo.trim(),
        tempo: nova.tempo ? Number(nova.tempo) : 0,
        departamentoId: nova.departamentoId || null,
        dia: nova.dia ? Number(nova.dia) : null,
        mes: nova.mes ? Number(nova.mes) : null,
        ano: nova.ano ? Number(nova.ano) : 0,
        lembrarDias: nova.lembrarDias ? Number(nova.lembrarDias) : null,
      });
      setNova({ ...vazia }); carregar();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  async function remover(t: TarefaAgendada) { if (!confirm('Remover tarefa?')) return; try { await api.del(`/empresas/${empresa.id}/tarefas/${t.id}`); carregar(); } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); } }
  const depNome = (id: string | null) => departamentos.find((d) => d.id === id)?.nome ?? '';
  const COLS = 'grid items-center gap-1.5 grid-cols-[1.6fr_70px_1.1fr_90px_90px_80px_90px_auto]';
  return (
    <div className="space-y-1">
      <p className="text-[12px] text-slate-500">[Gerenciar na <button onClick={() => navigate(`/entregas?q=${empresa.numero ?? ''}&tarefas=1`)} className="text-marca-600 hover:underline">Lista de Entregas</button>]</p>
      {/* cabecalho de colunas */}
      <div className={`${COLS} px-1 text-[12px] font-bold text-slate-600`}>
        <span></span><span></span><span></span><span className="text-center">Dia</span><span className="text-center">Mes</span><span className="text-center">Ano</span><span className="text-center">Lembrar em</span><span></span>
      </div>
      {/* linha nova */}
      <div className={COLS}>
        <input className={INP} placeholder="Descricao. Ex: Renovar certificado" value={nova.titulo} onChange={(e) => setNova((n) => ({ ...n, titulo: e.target.value }))} />
        <input className={`${INP} text-center`} placeholder="Tempo" inputMode="numeric" value={nova.tempo} onChange={(e) => setNova((n) => ({ ...n, tempo: e.target.value.replace(/\D/g, '') }))} />
        <select className={INP} value={nova.departamentoId} onChange={(e) => setNova((n) => ({ ...n, departamentoId: e.target.value }))}><option value="">Departamento...</option>{departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}</select>
        <select className={INP} value={nova.dia} onChange={(e) => setNova((n) => ({ ...n, dia: e.target.value }))}><option value="">Dia...</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Dia {d}</option>)}</select>
        <select className={INP} value={nova.mes} onChange={(e) => setNova((n) => ({ ...n, mes: e.target.value }))}><option value="">Mes...</option>{MESES_ABREV.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <input className={`${INP} text-center`} placeholder="0 = todos" inputMode="numeric" value={nova.ano} onChange={(e) => setNova((n) => ({ ...n, ano: e.target.value.replace(/\D/g, '') }))} />
        <input className={`${INP} text-center`} placeholder="(dias)" inputMode="numeric" value={nova.lembrarDias} onChange={(e) => setNova((n) => ({ ...n, lembrarDias: e.target.value.replace(/\D/g, '') }))} />
        <button onClick={adicionar} className="flex items-center justify-center gap-1 rounded bg-marca-500 px-3 py-2 text-sm font-medium text-white hover:bg-marca-600"><Plus size={15} /> Adicionar</button>
      </div>
      {/* existentes */}
      {tarefas.map((t) => (
        <TarefaLinha key={t.id} empresaId={empresa.id} tarefa={t} departamentos={departamentos} cols={COLS} depNome={depNome} onMudou={carregar} onRemover={() => remover(t)} />
      ))}
      {tarefas.length === 0 && <p className="text-[12px] text-slate-400">Nenhuma tarefa.</p>}
    </div>
  );
}

function TarefaLinha({ empresaId, tarefa, departamentos, cols, depNome, onMudou, onRemover }: {
  empresaId: string; tarefa: TarefaAgendada; departamentos: Departamento[]; cols: string;
  depNome: (id: string | null) => string; onMudou: () => void; onRemover: () => void;
}) {
  const toast = useToast();
  const [editando, setEditando] = useState(false);
  const fromT = () => ({
    titulo: tarefa.titulo, tempo: String(tarefa.tempo ?? ''), departamentoId: tarefa.departamentoId ?? '',
    dia: tarefa.dia ? String(tarefa.dia) : '', mes: tarefa.mes ? String(tarefa.mes) : '',
    ano: String(tarefa.ano ?? 0), lembrarDias: tarefa.lembrarDias != null ? String(tarefa.lembrarDias) : '',
  });
  const [form, setForm] = useState(fromT());
  function abrir() { setForm(fromT()); setEditando(true); }
  async function salvar() {
    if (!form.titulo.trim()) return toast('erro', 'Informe a descricao.');
    try {
      await api.put(`/empresas/${empresaId}/tarefas/${tarefa.id}`, {
        titulo: form.titulo.trim(),
        tempo: form.tempo ? Number(form.tempo) : 0,
        departamentoId: form.departamentoId || null,
        dia: form.dia ? Number(form.dia) : null,
        mes: form.mes ? Number(form.mes) : null,
        ano: form.ano ? Number(form.ano) : 0,
        lembrarDias: form.lembrarDias ? Number(form.lembrarDias) : null,
      });
      setEditando(false); onMudou();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  if (editando) {
    return (
      <div className={cols}>
        <input className={INP} value={form.titulo} onChange={(e) => setForm((f) => ({ ...f, titulo: e.target.value }))} />
        <input className={`${INP} text-center`} inputMode="numeric" value={form.tempo} onChange={(e) => setForm((f) => ({ ...f, tempo: e.target.value.replace(/\D/g, '') }))} />
        <select className={INP} value={form.departamentoId} onChange={(e) => setForm((f) => ({ ...f, departamentoId: e.target.value }))}><option value="">Departamento...</option>{departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}</select>
        <select className={INP} value={form.dia} onChange={(e) => setForm((f) => ({ ...f, dia: e.target.value }))}><option value="">Dia...</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Dia {d}</option>)}</select>
        <select className={INP} value={form.mes} onChange={(e) => setForm((f) => ({ ...f, mes: e.target.value }))}><option value="">Mes...</option>{MESES_ABREV.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <input className={`${INP} text-center`} inputMode="numeric" value={form.ano} onChange={(e) => setForm((f) => ({ ...f, ano: e.target.value.replace(/\D/g, '') }))} />
        <input className={`${INP} text-center`} inputMode="numeric" value={form.lembrarDias} onChange={(e) => setForm((f) => ({ ...f, lembrarDias: e.target.value.replace(/\D/g, '') }))} />
        <div className="flex gap-1.5">
          <button onClick={salvar} className="grid h-9 w-10 place-items-center rounded bg-status-ok text-white hover:bg-green-600" title="Salvar"><Check size={15} /></button>
          <button onClick={() => setEditando(false)} className="grid h-9 w-10 place-items-center rounded bg-slate-400 text-white hover:bg-slate-500" title="Cancelar"><X size={15} /></button>
        </div>
      </div>
    );
  }
  return (
    <div className={cols}>
      <div className={`${INP} bg-fundo`}>{tarefa.titulo}</div>
      <div className={`${INP} bg-fundo text-center`}>{tarefa.tempo}</div>
      <div className={`${INP} bg-fundo`}>{depNome(tarefa.departamentoId)}</div>
      <div className={`${INP} bg-fundo text-center`}>{tarefa.dia ? `Dia ${tarefa.dia}` : '—'}</div>
      <div className={`${INP} bg-fundo text-center`}>{tarefa.mes ? MESES_ABREV[tarefa.mes - 1] : '—'}</div>
      <div className={`${INP} bg-fundo text-center`}>{tarefa.ano}</div>
      <div className={`${INP} bg-fundo text-center`}>{tarefa.lembrarDias ?? '—'}</div>
      <div className="flex gap-1.5">
        <button onClick={abrir} className="grid h-9 w-10 place-items-center rounded bg-status-warn text-white hover:bg-amber-500" title="Editar"><Pencil size={15} /></button>
        <button onClick={onRemover} className="grid h-9 w-10 place-items-center rounded bg-status-danger text-white hover:bg-red-600" title="Remover"><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

// 11 - Responsaveis pelos departamentos
export function SecResponsaveis({ empresa, departamentos, usuarios, podeEditar, onMudou }: { empresa: EmpresaDetalhe; departamentos: Departamento[]; usuarios: UsuarioBasico[]; podeEditar: boolean; onMudou: () => void }) {
  const toast = useToast();
  const respPorDep = new Map(empresa.responsaveis.map((r) => [r.departamentoId, r.usuarioId]));
  async function definir(departamentoId: string, usuarioId: string) {
    try { await api.put(`/empresas/${empresa.id}/responsaveis`, { departamentoId, usuarioId }); toast('ok', 'Responsavel atualizado.'); onMudou(); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  return (
    <div>
      <div className="grid grid-cols-[1fr_1.4fr] gap-3 border-b border-slate-200 pb-1 text-[13px] font-bold text-slate-700">
        <span className="flex items-center gap-1">Departamento <Pencil size={12} className="text-marca-500" /></span>
        <span>Responsavel padrao</span>
      </div>
      {departamentos.map((d) => (
        <RespLinha key={d.id} dep={d} usuarios={usuarios} valor={respPorDep.get(d.id) ?? ''} podeEditar={podeEditar} onSalvar={(uid) => definir(d.id, uid)} />
      ))}
      {departamentos.length === 0 && <p className="py-2 text-[12px] text-slate-400">Nenhum departamento.</p>}
    </div>
  );
}

function RespLinha({ dep, usuarios, valor, podeEditar, onSalvar }: { dep: Departamento; usuarios: UsuarioBasico[]; valor: string; podeEditar: boolean; onSalvar: (uid: string) => void }) {
  const [editando, setEditando] = useState(false);
  return (
    <div className="grid grid-cols-[1fr_1.4fr] items-center gap-3 border-b border-slate-100 py-1.5">
      <span className="flex items-center gap-2 text-[13px] text-slate-700">
        {dep.nome}
        <span className="ml-auto pr-2 text-marca-400" title="Replicar">&raquo;&raquo;&raquo;</span>
      </span>
      <div className="flex items-center gap-1.5">
        <select className={`${INP} ${editando ? '' : 'bg-slate-100 text-slate-500'}`} disabled={!editando} value={valor} onChange={(e) => { onSalvar(e.target.value); }}>
          <option value="">— sem responsavel —</option>
          {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
        </select>
        {podeEditar && <button onClick={() => setEditando((v) => !v)} className="grid h-9 w-10 place-items-center rounded bg-status-warn text-white hover:bg-amber-500" title="Editar"><Pencil size={15} /></button>}
      </div>
    </div>
  );
}

// 12 - Arquivos anexos
function SecAnexos({ empresa, departamentos, onMudou }: { empresa: EmpresaDetalhe; departamentos: Departamento[]; onMudou: () => void }) {
  const { sessao } = useAuth();
  const toast = useToast();
  const podeUpload = temPermissao(sessao, 'documentos_upload');
  const podeExcluir = temPermissao(sessao, 'documentos_excluir');
  const [enviando, setEnviando] = useState(false);
  const [descricao, setDescricao] = useState('');
  const [departamentoId, setDepartamentoId] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  // Senha do certificado digital da empresa (e-CNPJ) — fica aqui, junto do certificado anexado.
  const podeEditar = temPermissao(sessao, 'empresas_editar');
  const [certSenha, setCertSenha] = useState(empresa.certSenha ?? '');
  const [salvandoCert, setSalvandoCert] = useState(false);
  async function salvarCert() {
    setSalvandoCert(true);
    try { await api.put(`/empresas/${empresa.id}`, { certSenha: certSenha || null }); toast('ok', 'Senha do certificado salva.'); onMudou(); }
    catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); } finally { setSalvandoCert(false); }
  }
  async function adicionar() {
    if (!arquivo) return toast('erro', 'Escolha um arquivo.');
    const fd = new FormData(); fd.append('arquivos', arquivo);
    setEnviando(true);
    try { await api.upload(`/empresas/${empresa.id}/anexos`, fd); setArquivo(null); setDescricao(''); toast('ok', 'Arquivo anexado.'); onMudou(); }
    catch (err) { toast('erro', err instanceof ApiError ? err.message : 'Erro'); } finally { setEnviando(false); }
  }
  // abrir=true: abre numa aba (visualizar); senão baixa com o nome original
  async function baixar(anexoId: string, nome: string, abrir = false) {
    const res = await fetch(`${BASE}/empresas/${empresa.id}/anexos/${anexoId}/download`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    if (!res.ok) return toast('erro', 'Falha no download.');
    const blob = await res.blob(); const url = URL.createObjectURL(blob);
    if (abrir) { window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000); return; }
    const a = document.createElement('a'); a.href = url; a.download = nome; a.click(); URL.revokeObjectURL(url);
  }
  async function remover(anexoId: string) { try { await api.del(`/empresas/${empresa.id}/anexos/${anexoId}`); onMudou(); } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); } }
  // contrato assinado (o mais recente) vai no topo da lista e no quadro de destaque
  const contrato = empresa.anexos.find((a) => /contrato/i.test(a.nomeArquivo) && /assinad/i.test(a.nomeArquivo)) ?? empresa.anexos.find((a) => /contrato/i.test(a.nomeArquivo));
  const ordenados = contrato ? [contrato, ...empresa.anexos.filter((a) => a.id !== contrato.id)] : empresa.anexos;
  return (
    <div className="space-y-3">
      {/* Senha do certificado digital da empresa (e-CNPJ) */}
      <div className="flex flex-wrap items-end gap-2 rounded border border-slate-200 bg-slate-50 p-2">
        <div className="min-w-[220px] flex-1">
          <label className={LBL}>Senha do certificado digital da empresa (e-CNPJ)</label>
          <CampoSenha className={INP} disabled={!podeEditar} value={certSenha} onChange={setCertSenha} placeholder="anexe o certificado abaixo e guarde a senha aqui" />
        </div>
        {podeEditar && <button onClick={salvarCert} disabled={salvandoCert} className="rounded bg-status-ok px-4 py-2 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-50">{salvandoCert ? '...' : 'Salvar senha'}</button>}
      </div>
      {podeUpload && (
        <div className="flex flex-wrap items-end gap-2">
          <input className={`${INP} min-w-[200px] flex-1`} placeholder="Descricao do arquivo a ser anexado(s)..." value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          <label className="flex flex-1 cursor-pointer items-center gap-2 rounded border border-slate-300 bg-white px-2 py-1.5 text-[12px] text-slate-500">
            <span className="truncate">{arquivo ? arquivo.name : 'Arquivo a ser anexado [ate 60MB]'}</span>
            <span className="ml-auto rounded bg-marca-400 px-2 py-0.5 text-white">Escolher</span>
            <input type="file" className="hidden" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </label>
          <select className={`${INP} w-auto`} value={departamentoId} onChange={(e) => setDepartamentoId(e.target.value)} title="Departamento (visual; nao persistido ainda)"><option value="">Departamento</option>{departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}</select>
          <button onClick={adicionar} disabled={enviando} className="flex items-center gap-2 rounded bg-marca-500 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600 disabled:opacity-50"><Plus size={15} /> Adicionar</button>
        </div>
      )}
      {/* Contrato de prestação de serviços assinado — em destaque (vem do onboarding como "Contrato assinado.pdf") */}
      {contrato ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <FileSignature size={28} className="shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-emerald-800">Contrato de prestação de serviços — assinado</div>
            <div className="truncate text-[12px] text-emerald-700">{contrato.nomeArquivo} · anexado em {new Date(contrato.createdAt).toLocaleDateString('pt-BR')} · {formatarBytes(contrato.tamanho)}</div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => baixar(contrato.id, contrato.nomeArquivo, true)} className="flex items-center gap-1 rounded border border-emerald-300 bg-white px-3 py-1.5 text-[12px] font-medium text-emerald-700 hover:bg-emerald-100"><ExternalLink size={13} /> Visualizar</button>
            <button onClick={() => baixar(contrato.id, contrato.nomeArquivo)} className="flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-emerald-700"><Download size={13} /> Baixar</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-800">
          <FileSignature size={22} className="shrink-0 text-amber-500" /> Contrato de prestação de serviços assinado ainda não está anexado nesta empresa.
        </div>
      )}
      <div className="grid grid-cols-[1fr_96px_80px_64px] items-center gap-2 border-b border-slate-200 pb-1 text-[12px] font-bold text-slate-600">
        <span className="flex items-center gap-1">Arquivos <Search size={13} className="text-marca-500" /></span><span>Anexado em</span><span className="text-right">Tamanho</span><span className="text-right">{empresa.anexos.length}</span>
      </div>
      <div className="divide-y divide-slate-100">
        {ordenados.map((a) => (
          <div key={a.id} className={`grid grid-cols-[1fr_96px_80px_64px] items-center gap-2 py-2 text-[13px] ${a.id === contrato?.id ? 'bg-emerald-50/50' : ''}`}>
            <button className="flex min-w-0 items-center gap-2 text-left text-marca-600 hover:underline" title="Baixar" onClick={() => baixar(a.id, a.nomeArquivo)}>
              <Paperclip size={14} className="shrink-0 text-slate-400" /><span className="truncate">{a.nomeArquivo}</span>
            </button>
            <span className="text-[12px] text-slate-500">{new Date(a.createdAt).toLocaleDateString('pt-BR')}</span>
            <span className="text-right text-[12px] text-slate-400">{formatarBytes(a.tamanho)}</span>
            <div className="flex items-center justify-end gap-3">
              <button onClick={() => baixar(a.id, a.nomeArquivo)} title="Baixar" className="text-marca-600 hover:text-marca-700"><Download size={14} /></button>
              {podeExcluir && <button onClick={() => remover(a.id)} title="Excluir" className="text-status-danger hover:text-red-700"><Trash2 size={14} /></button>}
            </div>
          </div>
        ))}
        {empresa.anexos.length === 0 && <p className="py-2 text-center text-[12px] text-slate-400">Nenhum arquivo.</p>}
      </div>
    </div>
  );
}

// 13 - Financeiro: histórico mês a mês (vencimento/pagamento) + linha do tempo da cobrança.
// Os dados de cobrança vivem no ERP (Nauta); consultamos por nautaLeadId via endpoint da Nauta
// (mesma origem; o módulo Obrigô roda dentro do app da Nauta).
interface MesFin {
  competencia: string; vencimento: string; valor: number; status: string;
  pagoEm: string | null; invoiceUrl: string | null;
  envios: { tipo: string; canal: string; ok: boolean; em: string }[];
}
const ST_FIN: Record<string, { label: string; cls: string }> = {
  a_vencer:    { label: 'A vencer',        cls: 'bg-slate-100 text-slate-600' },
  pago_antes:  { label: 'Pago adiantado',  cls: 'bg-emerald-100 text-emerald-700' },
  pago_dia:    { label: 'Pago',            cls: 'bg-emerald-100 text-emerald-700' },
  pago_depois: { label: 'Pago em atraso',  cls: 'bg-amber-100 text-amber-700' },
  vencido:     { label: 'Vencido',         cls: 'bg-red-100 text-red-700' },
};
// Mês dos serviços = mês anterior ao do vencimento (vence 10/10 → referente a 09)
function refBR(c: string) { let a = Number(c.slice(0, 4)), m = Number(c.slice(5, 7)) - 1; if (m === 0) { m = 12; a--; } return `${String(m).padStart(2, '0')}/${a}`; }
function dtBR(iso: string | null) { if (!iso) return '—'; const d = iso.slice(0, 10); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; }
function dtHoraBR(iso: string) { return `${dtBR(iso)} ${iso.slice(11, 16)}`; }

function SecFinanceiro({ empresa }: { empresa: EmpresaDetalhe }) {
  const toast = useToast();
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [avulsoModal, setAvulsoModal] = useState(false);
  const [avulsoKey, setAvulsoKey] = useState(0);
  const [meses, setMeses] = useState<MesFin[] | null>(null);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    if (!empresa.nautaLeadId) { setMeses([]); return; }
    fetch(`/api/financeiro/historico-cliente?lead=${encodeURIComponent(empresa.nautaLeadId)}`, { credentials: 'include' })
      .then(async (r) => { if (!r.ok) throw new Error('Falha ao carregar'); return r.json(); })
      .then((d) => setMeses(d.meses ?? []))
      .catch(() => setErro('Não foi possível carregar o histórico financeiro.'));
  }, [empresa.nautaLeadId]);

  if (!empresa.nautaLeadId) return <p className="text-[13px] text-slate-500">Esta empresa não está vinculada ao financeiro do ERP.</p>;
  const recarregar = () => {
    fetch(`/api/financeiro/historico-cliente?lead=${encodeURIComponent(empresa.nautaLeadId!)}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null)).then((d) => d && setMeses(d.meses ?? [])).catch(() => {});
  };
  // Exclui a cobrança do mês (só não pagas): apaga o boleto no Asaas e o mês deixa de ser cobrado
  async function excluir(m: MesFin) {
    if (!window.confirm(`Excluir a cobrança referente a ${refBR(m.competencia)} (vencimento ${dtBR(m.vencimento)})?\n\nO boleto é apagado também no Asaas e esse mês não será mais cobrado.`)) return;
    setExcluindo(m.competencia);
    try {
      const r = await fetch(`/api/financeiro/${encodeURIComponent(empresa.nautaLeadId!)}/cobranca?competencia=${m.competencia}`, { method: 'DELETE', credentials: 'include' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Erro ao excluir');
      toast('ok', `Cobrança referente a ${refBR(m.competencia)} excluída.`);
      recarregar();
    } catch (e) { toast('erro', (e as Error).message); }
    finally { setExcluindo(null); }
  }
  let historico: JSX.Element;
  if (erro) historico = <p className="text-[13px] text-status-danger">{erro}</p>;
  else if (meses === null) historico = <div className="py-6 text-center text-slate-400"><Loader2 size={20} className="mx-auto animate-spin" /></div>;
  else if (meses.length === 0) historico = <p className="text-[13px] text-slate-500">Nenhuma cobrança registrada para este cliente ainda.</p>;
  else historico = (
    <div className="overflow-hidden rounded border border-slate-200">
      <table className="w-full text-[13px]">
        <thead className="bg-slate-50 text-left text-[12px] font-semibold text-slate-500">
          <tr><th className="px-3 py-2" title="Mês dos serviços cobrados (mês anterior ao vencimento)">Referente a</th><th className="px-3 py-2">Vencimento</th><th className="px-3 py-2">Valor</th><th className="px-3 py-2">Situação</th><th className="px-3 py-2">Pago em</th><th className="w-8" /></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {meses.map((m) => {
            const st = ST_FIN[m.status] ?? ST_FIN.a_vencer;
            const exp = aberto === m.competencia;
            return (
              <Fragment key={m.competencia + m.vencimento}>
                <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setAberto(exp ? null : m.competencia)}>
                  <td className="px-3 py-2 font-medium text-slate-700">{refBR(m.competencia)}</td>
                  <td className="px-3 py-2 text-slate-600">{dtBR(m.vencimento)}</td>
                  <td className="px-3 py-2 text-slate-600">R$ {m.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>{st.label}</span></td>
                  <td className="px-3 py-2 text-slate-600">{dtBR(m.pagoEm)}</td>
                  <td className="px-3 py-2 text-slate-400">
                    <div className="flex items-center justify-end gap-3">
                      {(m.status === 'vencido' || m.status === 'a_vencer') && (
                        <button title="Excluir esta cobrança (apaga também no Asaas)" disabled={excluindo === m.competencia}
                          onClick={(ev) => { ev.stopPropagation(); excluir(m); }} className="text-status-danger hover:opacity-70 disabled:opacity-50">
                          {excluindo === m.competencia ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        </button>
                      )}
                      <span>{exp ? '▲' : '▼'}</span>
                    </div>
                  </td>
                </tr>
                {exp && (
                  <tr className="bg-fundo"><td colSpan={6} className="border-l-4 border-marca-400 px-4 py-3">
                    <p className="mb-2 text-[12px] font-bold text-slate-600">Linha do tempo da cobrança referente a {refBR(m.competencia)} (vence {dtBR(m.vencimento)})</p>
                    <ul className="space-y-1.5 text-[13px]">
                      {m.envios.length === 0 && <li className="text-slate-400">Nenhum envio registrado.</li>}
                      {m.envios.map((e, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <span className={e.ok ? 'text-status-ok' : 'text-status-danger'}>●</span>
                          <span className="text-slate-700">Cobrança enviada por <b>{e.canal === 'whatsapp' ? 'WhatsApp' : 'E-mail'}</b> ({e.tipo})</span>
                          <span className="text-slate-400">— {dtHoraBR(e.em)}{e.ok ? '' : ' · falhou'}</span>
                        </li>
                      ))}
                      <li className="flex items-center gap-2 text-slate-400"><span>○</span> E-mail aberto <span className="text-[11px]">— monitoramento ainda não ativo</span></li>
                      <li className="flex items-center gap-2 text-slate-400"><span>○</span> Link de pagamento clicado <span className="text-[11px]">— monitoramento ainda não ativo</span></li>
                      <li className="flex items-center gap-2">
                        {m.pagoEm
                          ? <><span className="text-status-ok">●</span><span className="text-slate-700">Pagamento confirmado</span><span className="text-slate-400">— {dtBR(m.pagoEm)}</span></>
                          : <><span className="text-slate-300">○</span><span className="text-slate-500">{m.status === 'vencido' ? 'Pagamento em aberto (vencido)' : 'Aguardando pagamento'}</span></>}
                      </li>
                      {m.invoiceUrl && <li className="pt-1"><a href={m.invoiceUrl} target="_blank" rel="noopener noreferrer" className="text-marca-600 hover:underline">Abrir fatura/boleto ↗</a></li>}
                    </ul>
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-4">
      <CobrancaConfig leadId={empresa.nautaLeadId} onVencimentoAlterado={recarregar} onCobrarAvulso={() => setAvulsoModal(true)} />
      <ServicosAvulsos leadId={empresa.nautaLeadId} recarregarKey={avulsoKey} />
      {avulsoModal && <ServicoAvulsoModal leadId={empresa.nautaLeadId} onClose={() => setAvulsoModal(false)} onCriado={() => { setAvulsoModal(false); setAvulsoKey((k) => k + 1); }} />}
      {historico}
    </div>
  );
}

// Responsável pelo financeiro (destino de boleto/WhatsApp/e-mail) + alteração do dia de vencimento
function CobrancaConfig({ leadId, onVencimentoAlterado, onCobrarAvulso }: { leadId: string; onVencimentoAlterado: () => void; onCobrarAvulso: () => void }) {
  const toast = useToast();
  const [resp, setResp] = useState<{ nome: string; email: string; whatsapp: string } | null>(null);
  const [dia, setDia] = useState<number | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [modal, setModal] = useState(false);
  const url = `/api/financeiro/${encodeURIComponent(leadId)}/cobranca`;

  useEffect(() => {
    fetch(url, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return;
      setResp({ nome: d.responsavel.nome, email: d.responsavel.email, whatsapp: d.responsavel.whatsapp ? maskPhone(d.responsavel.whatsapp) : '' });
      setDia(d.diaVencimento);
    }).catch(() => {});
  }, [url]);

  async function salvar() {
    if (!resp) return;
    setSalvando(true);
    try {
      const r = await fetch(url, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(resp) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Erro ao salvar');
      toast('ok', 'Responsável pelo financeiro salvo — as próximas cobranças vão para esses contatos.');
    } catch (e) { toast('erro', (e as Error).message); }
    finally { setSalvando(false); }
  }

  if (!resp) return <div className="py-3 text-center text-slate-400"><Loader2 size={18} className="mx-auto animate-spin" /></div>;
  const campo = 'w-full rounded border border-slate-300 px-2.5 py-1.5 text-[13px] focus:border-marca-500 focus:outline-none';
  return (
    <div className="rounded border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[13px] font-bold text-slate-700">Responsável pelo financeiro</p>
          <p className="text-[12px] text-slate-500">O sistema envia boletos e avisos de cobrança para estes contatos.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-slate-500">{dia ? <>Vence todo dia <b className="text-slate-700">{dia}</b></> : 'Sem dia de vencimento'}</span>
          <button onClick={() => setModal(true)} className="inline-flex items-center gap-1.5 rounded bg-marca-500 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-marca-600">
            <CalendarDays size={14} /> Alterar vencimento
          </button>
          <button onClick={onCobrarAvulso} className="inline-flex items-center gap-1.5 rounded bg-status-info px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90" style={{ background: '#69a8d9' }}>
            <DollarSign size={14} /> Cobrar serviço avulso
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-slate-500">Nome</span>
          <input className={campo} value={resp.nome} onChange={(e) => setResp({ ...resp, nome: e.target.value })} placeholder="Quem recebe a cobrança" /></label>
        <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-slate-500">E-mail</span>
          <input type="email" className={campo} value={resp.email} onChange={(e) => setResp({ ...resp, email: e.target.value.trim() })} placeholder="financeiro@empresa.com.br" /></label>
        <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-slate-500">WhatsApp</span>
          <input className={campo} value={resp.whatsapp} onChange={(e) => setResp({ ...resp, whatsapp: maskPhone(e.target.value) })} placeholder="(00) 00000-0000" inputMode="tel" /></label>
      </div>
      <div className="mt-3 flex justify-end">
        <button onClick={salvar} disabled={salvando} className="inline-flex items-center gap-1.5 rounded bg-status-ok px-4 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {salvando ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Salvar responsável
        </button>
      </div>
      {modal && <AlterarVencimentoModal url={url} diaAtual={dia} onClose={() => setModal(false)}
        onFeito={(novo) => { setDia(novo); setModal(false); onVencimentoAlterado(); }} />}
    </div>
  );
}

function AlterarVencimentoModal({ url, diaAtual, onClose, onFeito }: { url: string; diaAtual: number | null; onClose: () => void; onFeito: (dia: number) => void }) {
  const toast = useToast();
  const [dia, setDia] = useState(diaAtual ? String(diaAtual) : '');
  const [enviando, setEnviando] = useState(false);
  async function confirmar() {
    const n = Number(dia);
    if (!Number.isInteger(n) || n < 1 || n > 31) { toast('erro', 'Informe um dia entre 1 e 31.'); return; }
    setEnviando(true);
    try {
      const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dia: n }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Erro ao alterar o vencimento');
      const boletos: { ok: boolean; vencimentoAntigo: string; erro?: string }[] = j.boletos ?? [];
      const falhas = boletos.filter((b) => !b.ok);
      const ok = boletos.length - falhas.length;
      toast(falhas.length ? 'erro' : 'ok', falhas.length
        ? `Vencimento alterado para o dia ${n}, mas ${falhas.length} boleto(s) não mudaram: ${falhas.map((x) => `${x.vencimentoAntigo} (${x.erro})`).join('; ')}`
        : `Vencimento alterado para todo dia ${n}${ok ? ` — ${ok} boleto(s) em aberto ajustado(s) no Asaas` : ''}.`);
      onFeito(n);
    } catch (e) { toast('erro', (e as Error).message); setEnviando(false); }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-lg bg-white p-6 text-center shadow-xl">
        <button onClick={onClose} className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"><X size={18} /></button>
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-marca-500/10 text-marca-500"><CalendarDays size={22} /></div>
        <h3 className="text-[16px] font-bold text-slate-800">Alterar vencimento</h3>
        <p className="mt-1 text-[12px] text-slate-500">Novo dia fixo de vencimento do honorário. Vale para os boletos em aberto que ainda não venceram e para os próximos meses.</p>
        <div className="mt-4 flex items-center justify-center gap-2">
          <span className="text-[13px] text-slate-600">Todo dia</span>
          <input type="number" min={1} max={31} value={dia} onChange={(e) => setDia(e.target.value.replace(/\D/g, '').slice(0, 2))}
            className="w-20 rounded border border-slate-300 px-2 py-1.5 text-center text-[15px] font-bold focus:border-marca-500 focus:outline-none" autoFocus />
        </div>
        <p className="mt-2 text-[11px] text-slate-400">Boletos vencidos e links de atraso não mudam.</p>
        <div className="mt-5 flex justify-center gap-2">
          <button onClick={onClose} className="rounded bg-status-warn px-4 py-1.5 text-[13px] font-semibold text-white hover:opacity-90">Cancelar</button>
          <button onClick={confirmar} disabled={enviando} className="inline-flex items-center gap-1.5 rounded bg-status-ok px-4 py-1.5 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
            {enviando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Serviços avulsos (cobrança única no Asaas, fora do honorário) ----------
interface ServicoAvulso { id: string; servico: string; valor: number; vencimento: string; status: string; pago_em: string | null; invoice_url: string | null }
const PAGO_AV = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);
const brlAv = (n: number) => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

function ServicosAvulsos({ leadId, recarregarKey }: { leadId: string; recarregarKey: number }) {
  const toast = useToast();
  const [lista, setLista] = useState<ServicoAvulso[] | null>(null);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const url = `/api/financeiro/${encodeURIComponent(leadId)}/avulsos`;
  const carregar = () => { fetch(url, { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])).then(setLista).catch(() => setLista([])); };
  useEffect(carregar, [url, recarregarKey]);

  async function excluir(sv: ServicoAvulso) {
    if (!window.confirm(`Excluir a cobrança do serviço "${sv.servico}" (${brlAv(sv.valor)})?\n\nO boleto é apagado também no Asaas.`)) return;
    setExcluindo(sv.id);
    try {
      const r = await fetch(`${url}?id=${encodeURIComponent(sv.id)}`, { method: 'DELETE', credentials: 'include' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Erro ao excluir');
      toast('ok', 'Cobrança do serviço excluída.'); carregar();
    } catch (e) { toast('erro', (e as Error).message); }
    finally { setExcluindo(null); }
  }

  if (!lista || lista.length === 0) return null;
  const hoje = new Date().toLocaleDateString('sv-SE');
  return (
    <div className="overflow-hidden rounded border border-slate-200 bg-white">
      <p className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[12px] font-bold text-slate-600">Serviços avulsos</p>
      <table className="w-full text-[13px]">
        <thead className="text-left text-[12px] font-semibold text-slate-500">
          <tr><th className="px-3 py-2">Serviço</th><th className="px-3 py-2">Vencimento</th><th className="px-3 py-2">Valor</th><th className="px-3 py-2">Situação</th><th className="w-20" /></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lista.map((sv) => {
            const pago = PAGO_AV.has(sv.status);
            const vencido = !pago && sv.vencimento < hoje;
            return (
              <tr key={sv.id}>
                <td className="px-3 py-2 font-medium text-slate-700">{sv.servico}</td>
                <td className="px-3 py-2 text-slate-600">{dtBR(sv.vencimento)}</td>
                <td className="px-3 py-2 text-slate-600">{brlAv(sv.valor)}</td>
                <td className="px-3 py-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pago ? 'bg-emerald-100 text-emerald-700' : vencido ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                    {pago ? `Pago em ${dtBR(sv.pago_em)}` : vencido ? 'Vencido' : 'Em aberto'}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-3">
                    {sv.invoice_url && <a href={sv.invoice_url} target="_blank" rel="noopener noreferrer" title="Abrir boleto/PIX" className="text-status-info hover:opacity-70"><DollarSign size={14} /></a>}
                    {!pago && (
                      <button title="Excluir esta cobrança (apaga também no Asaas)" onClick={() => excluir(sv)} disabled={excluindo === sv.id} className="text-status-danger hover:opacity-70 disabled:opacity-50">
                        {excluindo === sv.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ServicoAvulsoModal({ leadId, onClose, onCriado }: { leadId: string; onClose: () => void; onCriado: () => void }) {
  const toast = useToast();
  const [servico, setServico] = useState('');
  const [valor, setValor] = useState(''); // máscara de moeda: "1.234,56"
  const [venc, setVenc] = useState('');
  const [enviar, setEnviar] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const hoje = new Date().toLocaleDateString('sv-SE');
  const mascaraMoeda = (v: string) => { const d = v.replace(/\D/g, '').replace(/^0+/, ''); if (!d) return ''; const n = Number(d) / 100; return n.toLocaleString('pt-BR', { minimumFractionDigits: 2 }); };
  const valorNum = () => Number(valor.replace(/\./g, '').replace(',', '.')) || 0;

  async function salvar() {
    if (!servico.trim()) { toast('erro', 'Informe o serviço prestado.'); return; }
    if (!(valorNum() > 0)) { toast('erro', 'Informe o valor.'); return; }
    if (!venc || venc < hoje) { toast('erro', 'Informe um vencimento a partir de hoje.'); return; }
    setSalvando(true);
    try {
      const r = await fetch(`/api/financeiro/${encodeURIComponent(leadId)}/avulsos`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ servico: servico.trim(), valor: valorNum(), vencimento: venc, enviar }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Erro ao gerar a cobrança');
      const envios: { canal: string; ok: boolean }[] = j.envio?.envios ?? [];
      const falhou = envios.some((e) => !e.ok);
      toast(falhou ? 'erro' : 'ok', enviar
        ? (falhou ? 'Cobrança gerada no Asaas, mas houve falha ao enviar para o cliente.' : 'Cobrança gerada no Asaas e enviada ao cliente.')
        : 'Cobrança gerada no Asaas.');
      if (j.invoice_url) { try { await navigator.clipboard.writeText(j.invoice_url); } catch { /* sem clipboard */ } }
      onCriado();
    } catch (e) { toast('erro', (e as Error).message); setSalvando(false); }
  }

  const campo = 'w-full rounded border border-slate-300 px-3 py-2 text-[13px] focus:border-marca-500 focus:outline-none';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
        <button onClick={onClose} className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"><X size={18} /></button>
        <div className="mb-4 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full" style={{ background: 'rgba(105,168,217,0.15)', color: '#69a8d9' }}><DollarSign size={22} /></div>
          <h3 className="text-[16px] font-bold text-slate-800">Cobrar serviço avulso</h3>
          <p className="mt-1 text-[12px] text-slate-500">Gera uma cobrança no Asaas separada do honorário mensal.</p>
        </div>
        <div className="space-y-3">
          <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-slate-500">Serviço prestado</span>
            <input className={campo} value={servico} onChange={(e) => setServico(e.target.value)} placeholder="Ex.: Alteração contratual, IRPF, certidão…" autoFocus /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-slate-500">Valor (R$)</span>
              <input className={campo} inputMode="numeric" value={valor} onChange={(e) => setValor(mascaraMoeda(e.target.value))} placeholder="0,00" /></label>
            <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-slate-500">Vencimento</span>
              <input type="date" className={campo} min={hoje} value={venc} onChange={(e) => setVenc(e.target.value)} /></label>
          </div>
          <label className="flex items-center justify-center gap-2 pt-1 text-[12px] text-slate-600">
            <input type="checkbox" checked={enviar} onChange={(e) => setEnviar(e.target.checked)} /> Enviar ao cliente agora (WhatsApp + e-mail, com PIX e boleto)
          </label>
        </div>
        <div className="mt-5 flex justify-center gap-2">
          <button onClick={onClose} className="rounded bg-status-warn px-4 py-1.5 text-[13px] font-semibold text-white hover:opacity-90">Cancelar</button>
          <button onClick={salvar} disabled={salvando} className="inline-flex items-center gap-1.5 rounded bg-status-ok px-4 py-1.5 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
            {salvando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Gerar cobrança
          </button>
        </div>
      </div>
    </div>
  );
}
