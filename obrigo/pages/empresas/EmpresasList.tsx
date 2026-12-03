import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Heart, Search, SlidersHorizontal, Mail, Download, XCircle, Network, Tags as TagsIcon, Printer, Calendar, Plus, MessageCircle, CheckCircle2, Users, ArrowUpDown, RotateCcw, Pencil, Trash2, RefreshCw, LayoutGrid, List as ListIcon, Rocket, Loader2, Power } from 'lucide-react';
import AtualizarCnpjModal from './AtualizarCnpjModal';
import { gerarFichaPdf } from '../../lib/fichaPdf';
import { api, ApiError } from '../../lib/api';
import { useAuth, temPermissao } from '../../lib/auth';
import { useScrollInfinito } from '../../lib/useScrollInfinito';
import { Badge, Spinner, useToast } from '../../components/ui';
import type {
  EmpresaLista,
  EmpresaDetalhe,
  Tag,
  Departamento,
  UsuarioBasico,
  GrupoEmpresa,
  MotivoCancelamento,
} from '../../lib/tipos';
import { formatarIdent } from '../../lib/tipos';
import { SecComentarios, SecContatos, SecTarefas, SecResponsaveis } from './EmpresaFicha';
import CobrancaModal from '../../../components/sistema/CobrancaModal';
import { Receipt } from 'lucide-react';

interface Pagina {
  items: EmpresaLista[];
  page: number;
  totalPages: number;
  total: number;
}

interface ChipF { kind: 'status' | 'grupo' | 'tag' | 'departamento' | 'contabilidade' | 'fase'; valor: string; label: string }

type OrdenarCampo = 'razao' | 'fantasia' | 'socio' | 'cnpj' | 'cidade' | 'uf' | 'regime' | 'cadastro';
const CAMPO_ORDEM: Record<OrdenarCampo, keyof EmpresaLista> = {
  razao: 'razaoSocial', fantasia: 'nomeFantasia', socio: 'socioResponsavel', cnpj: 'cnpj', cidade: 'cidade', uf: 'uf', regime: 'regimeNome', cadastro: 'dataEntrada',
};

// Alternador Kanban/Lista da tela de Onboarding (botões com ícones, estilo do sistema).
// Kanban = página de Onboarding (/sistema/onboarding); Lista = a lista de empresas em onboarding.
// listaHref: na Nauta (14/11/2026) "Lista" = a carteira inteira (/sistema/obrigo/empresas) — Empresas e Onboarding
// viraram uma tela só (menu "Empresas"); na Atuan segue a lista de empresas em onboarding.
export function VisaoToggle({ modo, listaHref = '/sistema/obrigo/empresas?onboarding=1' }: { modo: 'kanban' | 'lista'; listaHref?: string }) {
  const base = 'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold transition';
  const on = 'bg-marca-500 text-white';
  const off = 'bg-white text-slate-500 hover:bg-slate-100 border border-slate-300';
  return (
    <div className="flex items-center gap-1.5">
      <a href="/sistema/onboarding" className={`${base} ${modo === 'kanban' ? on : off}`} title="Ver em Kanban">
        <LayoutGrid size={15} /> Kanban
      </a>
      <a href={listaHref} className={`${base} ${modo === 'lista' ? on : off}`} title="Ver em lista">
        <ListIcon size={15} /> Lista
      </a>
    </div>
  );
}

export default function EmpresasList() {
  const { sessao } = useAuth();
  const ehNauta = /nauta/i.test(sessao?.escritorio?.nome ?? '');
  const toast = useToast();
  const navigate = useNavigate();
  const podeEditar = temPermissao(sessao, 'empresas_editar');
  const podeCriar = temPermissao(sessao, 'empresas_criar');
  const podeImportar = temPermissao(sessao, 'empresas_importar');
  const podeExcluir = temPermissao(sessao, 'empresas_excluir');
  const [searchParams] = useSearchParams();
  const motivoUrl = searchParams.get('motivo') ?? '';
  const grupoUrl = searchParams.get('grupo') ?? '';
  // Modo "Onboarding em lista": mostra só empresas ainda em onboarding, sem "Nova empresa",
  // com toggle Kanban/Lista (acessado a partir da tela de Onboarding).
  const onboardingMode = searchParams.get('onboarding') === '1';

  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState<'ativos' | 'inativos' | 'todos'>('ativos');
  const [tagId, setTagId] = useState('');
  const [departamentoId, setDepartamentoId] = useState('');
  const [grupoId, setGrupoId] = useState(grupoUrl);
  const [grupos, setGrupos] = useState<GrupoEmpresa[]>([]);
  const [motivos, setMotivos] = useState<MotivoCancelamento[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [tags, setTags] = useState<Tag[]>([]);
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [usuarios, setUsuarios] = useState<UsuarioBasico[]>([]);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  // combo +Filtros (chips agrupados por Status / Grupo / Tag / Departamento)
  const [comboTxt, setComboTxt] = useState('');
  const [comboAberto, setComboAberto] = useState(false);
  const [chips, setChips] = useState<ChipF[]>([]);
  // Popup "Cadastrar Cobrança" (copia a mensagem 🧾 NOVA COBRANÇA p/ o WhatsApp)
  const [cobrancaEmp, setCobrancaEmp] = useState<EmpresaLista | null>(null);
  const [contabilidade, setContabilidade] = useState<'' | 'atuan' | 'nauta'>('');
  const [fase, setFase] = useState<'' | 'onboarding' | 'concluido'>(''); // filtro: em onboarding x concluído
  const [ordenar, setOrdenar] = useState<OrdenarCampo>('razao');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  // painel inline expandido na linha (comentarios/tarefas/contatos/responsaveis)
  type PainelLinha = 'coment' | 'tarefas' | 'contatos' | 'resp';
  const [expandido, setExpandido] = useState<{ id: string; painel: PainelLinha } | null>(null);
  function togglePainel(id: string, painel: PainelLinha) {
    setExpandido((cur) => (cur && cur.id === id && cur.painel === painel ? null : { id, painel }));
  }
  // barra de acao ativa (so uma por vez; clicar de novo recolhe)
  const [barra, setBarra] = useState<'resp' | 'tags' | 'export' | 'relacao' | 'datas' | null>(null);
  // modal "Atualizar" (reconsulta a Receita e atualiza os cadastros)
  const [atualizarAberto, setAtualizarAberto] = useState(false);
  const toggleBarra = (b: 'resp' | 'tags' | 'export' | 'relacao' | 'datas') => setBarra((atual) => (atual === b ? null : b));
  const [respDepto, setRespDepto] = useState('');
  const [respUser, setRespUser] = useState('');
  const [tagsSel, setTagsSel] = useState<string[]>([]);
  const [tagTxt, setTagTxt] = useState('');
  const [tagAberto, setTagAberto] = useState(false);
  const [expDepto, setExpDepto] = useState('');
  const [expBloco, setExpBloco] = useState('50');
  const [expTipo, setExpTipo] = useState<'nomes' | 'enderecos'>('nomes');
  const [datas, setDatas] = useState({ aberturaDe: '', aberturaAte: '', desdeDe: '', desdeAte: '', ateDe: '', ateAte: '' });

  // Carrega filtros auxiliares uma vez
  useEffect(() => {
    api.get<GrupoEmpresa[]>('/grupos-empresa').then(setGrupos).catch(() => undefined);
    api.get<MotivoCancelamento[]>('/motivos-cancelamento').then(setMotivos).catch(() => undefined);
    api.get<Tag[]>('/tags').then(setTags).catch(() => undefined);
    api.get<Departamento[]>('/departamentos').then(setDepartamentos).catch(() => undefined);
    api.get<UsuarioBasico[]>('/usuarios').then(setUsuarios).catch(() => undefined);
  }, []);

  // debounce simples na busca (evita refazer a cada tecla)
  const [buscaDeb, setBuscaDeb] = useState(busca);
  useEffect(() => { const t = setTimeout(() => setBuscaDeb(busca), 300); return () => clearTimeout(t); }, [busca]);

  function montarQs(p: number) {
    const qs = new URLSearchParams({ page: String(p), limit: '25', status });
    if (buscaDeb.trim()) qs.set('busca', buscaDeb.trim());
    if (tagId) qs.set('tagId', tagId);
    if (departamentoId) qs.set('departamentoId', departamentoId);
    if (grupoId) qs.set('grupoId', grupoId);
    if (contabilidade) qs.set('contabilidade', contabilidade);
    if (fase) qs.set('fase', fase);
    if (motivoUrl) { qs.set('motivoId', motivoUrl); qs.set('status', 'todos'); }
    if (onboardingMode) { qs.set('somenteOnboarding', '1'); qs.set('status', 'ativos'); } // 03/12/2026: inativa sai do onboarding
    else qs.set('semMei', '1'); // MEIs aparecem só no menu MEI
    return qs.toString();
  }
  // scroll infinito: carrega mais empresas ao rolar
  const lista = useScrollInfinito<EmpresaLista>((p) => api.get<Pagina>(`/empresas?${montarQs(p)}`), [buscaDeb, status, tagId, departamentoId, grupoId, contabilidade, fase, motivoUrl, refresh]);
  const loading = lista.loading;
  const items = lista.items;
  const itensOrdenados = useMemo(() => {
    const campo = CAMPO_ORDEM[ordenar];
    return [...items].sort((a, b) => {
      const va = (a[campo] ?? '').toString().toLowerCase();
      const vb = (b[campo] ?? '').toString().toLowerCase();
      // datas (ISO) e cnpj comparam bem como string; o resto por localeCompare
      return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    });
  }, [items, ordenar, dir]);

  // Imprime a ficha completa (busca o detalhe e gera o PDF)
  const [imprimindoId, setImprimindoId] = useState<string | null>(null);
  async function imprimirFicha(e: EmpresaLista) {
    setImprimindoId(e.id);
    try {
      const det = await api.get<EmpresaDetalhe>(`/empresas/${e.id}`);
      await gerarFichaPdf(det, { regimeNome: e.regimeNome ?? undefined, grupoNome: e.grupoNome ?? undefined });
    } catch (err) { toast('erro', err instanceof ApiError ? err.message : 'Falha ao gerar o PDF.'); }
    finally { setImprimindoId(null); }
  }

  // Devolve o cliente ao Onboarding (some de Empresas, volta pro Kanban/lista de onboarding)
  const [reabrindoId, setReabrindoId] = useState<string | null>(null);
  async function reabrirOnboarding(e: EmpresaLista) {
    if (!confirm('Ao continuar esse cliente irá voltar para onboarding, deseja continuar?')) return;
    setReabrindoId(e.id);
    try {
      await api.post(`/empresas/${e.id}/reabrir-onboarding`);
      toast('ok', 'Cliente devolvido ao Onboarding.');
      setRefresh((r) => r + 1);
    } catch (err) { toast('erro', err instanceof ApiError ? err.message : 'Erro ao devolver ao Onboarding.'); }
    finally { setReabrindoId(null); }
  }

  // 03/12/2026 (usuário: "deixa somente aqui para ativar e inativar"): o ÚNICO lugar de ativar/inativar cliente.
  // Inativar = dispensa as demandas pendentes, encerra as cobranças para frente no ERP, sai do onboarding,
  // e o robô do PC (situacao_obrigo_crm.py) inativa no CRM da Elliza (painel, envios e robôs param de tratar como cliente).
  // Reativar desfaz tudo (as demandas dispensadas não voltam).
  const [situacaoId, setSituacaoId] = useState<string | null>(null);
  async function mudarSituacao(e: EmpresaLista) {
    if (e.ativo) {
      const obs = window.prompt(`INATIVAR ${e.razaoSocial}?

Sai do onboarding, das cobranças para frente, das demandas pendentes e do CRM da Elliza (painel e robôs).

Motivo (opcional):`, '');
      if (obs === null) return;
      // 03/12/2026 (usuário): dá para inativar só no operacional e continuar cobrando (etiqueta COBRANÇA MANTIDA)
      const manterCobranca = window.confirm(`Continuar COBRANDO ${e.razaoSocial}?

OK = some do operacional (onboarding, demandas, painel), mas o financeiro continua cobrando.
Cancelar = encerra também as cobranças para frente.`);
      setSituacaoId(e.id);
      try {
        await api.post(`/empresas/${e.id}/inativar-assistido`, { dispensarPendentes: true, manterCobranca, observacao: obs.trim() || 'Inativada pela lista de Empresas' });
        toast('ok', `${e.razaoSocial} inativada. Para ver as inativas: +Filtros › Exibir Inativas.`);
        setRefresh((r) => r + 1);
      } catch (err) { toast('erro', err instanceof ApiError ? err.message : 'Erro ao inativar.'); }
      finally { setSituacaoId(null); }
    } else {
      if (!confirm(`REATIVAR ${e.razaoSocial}?

Volta a ser cliente: cobranças, onboarding (se não tinha concluído) e CRM da Elliza.`)) return;
      setSituacaoId(e.id);
      try {
        await api.post(`/empresas/${e.id}/reativar`);
        toast('ok', `${e.razaoSocial} reativada.`);
        setRefresh((r) => r + 1);
      } catch (err) { toast('erro', err instanceof ApiError ? err.message : 'Erro ao reativar.'); }
      finally { setSituacaoId(null); }
    }
  }

  async function listadas(): Promise<EmpresaLista[]> {
    const qs = new URLSearchParams({ page: '1', limit: '10000', status });
    if (busca.trim()) qs.set('busca', busca.trim());
    if (tagId) qs.set('tagId', tagId);
    if (departamentoId) qs.set('departamentoId', departamentoId);
    if (contabilidade) qs.set('contabilidade', contabilidade);
    if (fase) qs.set('fase', fase);
    if (motivoUrl) { qs.set('motivoId', motivoUrl); qs.set('status', 'todos'); }
    if (onboardingMode) { qs.set('somenteOnboarding', '1'); qs.set('status', 'ativos'); } // 03/12/2026: inativa sai do onboarding
    else qs.set('semMei', '1'); // MEIs aparecem só no menu MEI
    const todas = await api.get<Pagina>(`/empresas?${qs}`);
    return todas.items;
  }
  async function idsListados(): Promise<string[]> {
    return (await listadas()).map((e) => e.id);
  }

  // Consulta de Optantes do Simples Nacional/SIMEI das empresas listadas (com CNPJ), uma por vez com pausa
  const [optantes, setOptantes] = useState<{ feito: number; total: number } | null>(null);
  async function atualizarOptantes() {
    try {
      const alvo = (await listadas()).filter((e) => (e.cnpj ?? '').replace(/\D/g, '').length === 14);
      if (!alvo.length) return toast('erro', 'Nenhuma empresa listada com CNPJ.');
      if (!confirm(`Consultar Optantes do Simples Nacional de ${alvo.length} empresa(s) listada(s)? Leva cerca de ${Math.ceil(alvo.length * 2.5 / 60)} min.`)) return;
      let opt = 0, falhas = 0;
      setOptantes({ feito: 0, total: alvo.length });
      for (let i = 0; i < alvo.length; i++) {
        try {
          const r = await api.post<{ simplesOptante: string | null }>(`/sitfiscal/receita/${alvo[i].id}`);
          if (r.simplesOptante === 'sim') opt++;
        } catch { falhas++; }
        setOptantes({ feito: i + 1, total: alvo.length });
        await new Promise((ok) => setTimeout(ok, 2000));
      }
      toast('ok', `Optantes do Simples: ${alvo.length - falhas} consultada(s), ${opt} optante(s)${falhas ? `, ${falhas} sem resposta` : ''}.`);
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro na consulta de optantes.'); }
    finally { setOptantes(null); setRefresh((r) => r + 1); }
  }

  async function adicionarTags() {
    if (!tagsSel.length) return toast('erro', 'Selecione ao menos uma tag.');
    try {
      const ids = await idsListados();
      if (!ids.length) return toast('erro', 'Nenhuma empresa listada.');
      const r = await api.post<{ afetadas: number }>('/empresas/acoes-massa', { empresaIds: ids, acao: 'aplicar_tags', tagIds: tagsSel });
      toast('ok', `${r.afetadas} empresa(s) atualizada(s).`);
      setBarra(null); setTagsSel([]); setBusca((b) => b);
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }

  async function atualizarResponsavel() {
    if (!respDepto || !respUser) return toast('erro', 'Selecione o departamento e o responsavel.');
    try {
      const ids = await idsListados();
      if (!ids.length) return toast('erro', 'Nenhuma empresa listada.');
      const r = await api.post<{ afetadas: number }>('/empresas/acoes-massa', { empresaIds: ids, acao: 'alterar_responsavel', departamentoId: respDepto, usuarioId: respUser });
      toast('ok', `${r.afetadas} empresa(s) atualizada(s).`);
      setBarra(null);
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro'); }
  }
  function ordenarPor(campo: OrdenarCampo) {
    if (ordenar === campo) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setOrdenar(campo); setDir('asc'); }
  }

  // Aplica um chip de filtro (so um por tipo; novo do mesmo tipo substitui)
  function addChip(c: ChipF) {
    setChips((cur) => [...cur.filter((x) => x.kind !== c.kind), c]);
    if (c.kind === 'status') setStatus(c.valor as 'ativos' | 'inativos' | 'todos');
    if (c.kind === 'grupo') setGrupoId(c.valor);
    if (c.kind === 'tag') setTagId(c.valor);
    if (c.kind === 'departamento') setDepartamentoId(c.valor);
    if (c.kind === 'contabilidade') setContabilidade(c.valor as 'atuan' | 'nauta');
    if (c.kind === 'fase') setFase(c.valor as 'onboarding' | 'concluido');
    setComboTxt(''); setComboAberto(false);
  }
  function removeChip(c: ChipF) {
    setChips((cur) => cur.filter((x) => !(x.kind === c.kind && x.valor === c.valor)));
    if (c.kind === 'status') setStatus('ativos');
    if (c.kind === 'grupo') setGrupoId('');
    if (c.kind === 'tag') setTagId('');
    if (c.kind === 'departamento') setDepartamentoId('');
    if (c.kind === 'contabilidade') setContabilidade('');
    if (c.kind === 'fase') setFase('');
  }

  async function excluirEmpresa(id: string, razao: string) {
    if (!confirm(`Apagar a empresa "${razao}"? Esta acao nao pode ser desfeita.`)) return;
    try {
      await api.del(`/empresas/${id}`);
      toast('ok', 'Empresa apagada.');
      setRefresh((r) => r + 1);
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro ao apagar.'); }
  }

  const ICONE = 'flex h-9 w-9 items-center justify-center rounded hover:opacity-80';

  // opcoes do combo +Filtros (filtradas pelo texto digitado)
  const tq = comboTxt.trim().toLowerCase();
  const optsStatus = ([
    { valor: 'inativos', label: 'Ocultar Ativas' },
    { valor: 'todos', label: 'Exibir Inativas' },
  ] as const).filter((o) => o.label.toLowerCase().includes(tq));
  const optsContab = (ehNauta ? [] : [
    { valor: 'atuan', label: 'Atuan' },
    { valor: 'nauta', label: 'Nauta Contabilidade' },
  ] as const).filter((o) => o.label.toLowerCase().includes(tq) || 'contabilidade'.includes(tq));
  const optsFase = (onboardingMode ? [] : [
    { valor: 'onboarding', label: 'Em onboarding' },
    { valor: 'concluido', label: 'Onboarding concluído' },
  ]).filter((o) => o.label.toLowerCase().includes(tq) || 'onboarding'.includes(tq));
  const optsGrupos = grupos.filter((g) => g.nome.toLowerCase().includes(tq));
  const optsTags = tags.filter((t) => t.nome.toLowerCase().includes(tq));
  const optsDeptos = departamentos.filter((d) => d.nome.toLowerCase().includes(tq));

  return (
    <div className="-m-6 min-h-full bg-fundo p-5 text-[13px]">
      {cobrancaEmp?.nautaLeadId && (
        <CobrancaModal leadId={cobrancaEmp.nautaLeadId} nome={cobrancaEmp.razaoSocial} cnpj={cobrancaEmp.cnpj ? formatarIdent('CNPJ', cobrancaEmp.cnpj) : undefined} onClose={() => setCobrancaEmp(null)} />
      )}
      {/* Cabecalho */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-slate-500">
          {onboardingMode ? <Rocket size={16} className="text-marca-500" /> : <Heart size={16} className="text-slate-400" />}
          <span className="text-slate-300">›</span>
          <span className="text-slate-700">{onboardingMode ? 'Onboarding — clientes em processo' : 'Empresas clientes do escritorio [F3]'}</span>
        </div>
        {onboardingMode
          ? <VisaoToggle modo="lista" />
          : ehNauta ? <VisaoToggle modo="lista" listaHref="/sistema/obrigo/empresas" />
          : <input className="w-48 rounded border border-slate-300 bg-white px-2 py-1 text-[12px]" placeholder="Central de ajuda" disabled />}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-marca-400" />
          <input className="w-full rounded border border-marca-300 bg-white py-2 pl-9 pr-3 text-[13px] outline-none focus:border-marca-500" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar na relacao" />
        </div>
        <button onClick={() => setMostrarFiltros((v) => !v)} className="flex items-center gap-2 rounded bg-roxo-300 px-4 py-2 text-sm font-medium text-white hover:bg-roxo-400"><SlidersHorizontal size={15} /> +Filtros</button>

        <div className="flex items-center gap-1">
          <button title="Exporta e-mails em bloco" onClick={() => toggleBarra('export')} className={`${ICONE} bg-status-ok/15 text-status-ok`}><Mail size={18} /></button>
          {podeImportar && <button title="Importar cadastros" onClick={() => navigate('/empresas/importar')} className={`${ICONE} bg-marca-100 text-marca-600`}><Download size={18} /></button>}
          <button title="Motivos de cancelamento" onClick={() => navigate('/empresas/motivos')} className={`${ICONE} bg-red-100 text-red-500`}><XCircle size={18} /></button>
          <button title="Alterar responsaveis pelo dpto da(s) empresa(s) listada(s)" onClick={() => { toggleBarra('resp'); setRespDepto(departamentos[0]?.id ?? ''); setRespUser(usuarios[0]?.id ?? ''); }} className={`${ICONE} bg-marca-100 text-marca-600`}><Network size={18} /></button>
          <button title="Incluir tag's em massa nas empresas listadas" onClick={() => { toggleBarra('tags'); setTagsSel([]); }} className={`${ICONE} bg-status-ok/15 text-status-ok`}><TagsIcon size={18} /></button>
          <button title="Relacao de empresas" onClick={() => toggleBarra('relacao')} className={`${ICONE} bg-roxo-100 text-roxo-500`}><Printer size={18} /></button>
          <button title="Exibir/Ocultar datas" onClick={() => toggleBarra('datas')} className={`${ICONE} bg-red-100 text-red-500`}><Calendar size={18} /></button>
        </div>

        <button className="flex items-center gap-2 rounded bg-status-ok px-4 py-2 text-sm font-medium text-white hover:bg-emerald-600"><Search size={16} /> Filtrar</button>
        {podeEditar && <button title="Consultar Optantes do Simples Nacional / SIMEI das empresas listadas" onClick={atualizarOptantes} disabled={!!optantes} className="flex items-center gap-2 rounded bg-roxo-400 px-4 py-2 text-sm font-medium text-white hover:bg-roxo-500 disabled:opacity-80">{optantes ? <><Loader2 size={16} className="animate-spin" /> Simples {optantes.feito}/{optantes.total}</> : <><Search size={16} /> Optantes Simples</>}</button>}
        {podeEditar && <button title="Reconsultar a Receita e atualizar os dados cadastrais (CNPJ)" onClick={() => setAtualizarAberto(true)} className="flex items-center gap-2 rounded bg-status-info px-4 py-2 text-sm font-medium text-white hover:opacity-90"><RefreshCw size={16} /> Atualizar</button>}
        {podeCriar && !onboardingMode && <button onClick={() => navigate('/empresas/nova')} className="flex items-center gap-2 rounded bg-marca-500 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600"><Plus size={16} /> Nova empresa</button>}
      </div>

      <AtualizarCnpjModal aberto={atualizarAberto} onFechar={() => setAtualizarAberto(false)} onConcluido={() => setRefresh((r) => r + 1)} />

      {/* Barra: Alterar responsavel pelo dpto */}
      {barra === 'resp' && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-[260px] flex-1">
            <label className="mb-0.5 block text-[12px] font-medium text-slate-600">Atualizar nas {lista.total} empresas listadas o responsavel do dpto:</label>
            <select className="w-full rounded border border-marca-300 bg-white px-2 py-2 text-[13px]" value={respDepto} onChange={(e) => setRespDepto(e.target.value)}>
              {departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
            </select>
          </div>
          <div className="min-w-[220px]">
            <label className="mb-0.5 block text-[12px] font-medium text-slate-600">Para o responsavel:</label>
            <select className="w-full rounded border border-slate-300 bg-white px-2 py-2 text-[13px]" value={respUser} onChange={(e) => setRespUser(e.target.value)}>
              {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
            </select>
          </div>
          <button onClick={atualizarResponsavel} className="flex items-center gap-2 rounded bg-marca-400 px-5 py-2 text-sm font-medium text-white hover:bg-marca-500"><Network size={16} /> OK - Atualizar</button>
          <button onClick={() => setBarra(null)} className="flex items-center gap-2 rounded bg-status-warn px-5 py-2 text-sm font-medium text-white hover:bg-amber-500"><RotateCcw size={16} /> Cancelar</button>
        </div>
      )}

      {/* Barra: Incluir tags em massa */}
      {barra === 'tags' && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="relative min-w-[260px] flex-1">
            <label className="mb-0.5 block text-[12px] font-medium text-slate-600">Adicionar nas {lista.total} empresas listadas as Tag's:</label>
            <div className="flex flex-wrap items-center gap-1.5 rounded border border-marca-300 bg-white px-2 py-1.5">
              {tagsSel.map((id) => {
                const t = tags.find((x) => x.id === id);
                return <span key={id} className="inline-flex items-center gap-1 rounded bg-fundo px-2 py-0.5 text-[12px] text-slate-600"><button onClick={() => setTagsSel((a) => a.filter((x) => x !== id))} className="text-slate-400 hover:text-red-500">×</button>{t?.nome ?? id}</span>;
              })}
              <input className="min-w-[120px] flex-1 text-[13px] outline-none" placeholder="Tag's..." value={tagTxt}
                onChange={(e) => { setTagTxt(e.target.value); setTagAberto(true); }}
                onFocus={() => setTagAberto(true)} onBlur={() => setTimeout(() => setTagAberto(false), 150)} />
            </div>
            {tagAberto && (
              <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded border border-slate-200 bg-white shadow-lg">
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Tag's</div>
                {tags.filter((t) => !tagsSel.includes(t.id) && t.nome.toLowerCase().includes(tagTxt.trim().toLowerCase())).map((t) => (
                  <button key={t.id} onMouseDown={() => { setTagsSel((a) => [...a, t.id]); setTagTxt(''); }} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">{t.nome}</button>
                ))}
                {tags.filter((t) => !tagsSel.includes(t.id) && t.nome.toLowerCase().includes(tagTxt.trim().toLowerCase())).length === 0 && (
                  <div className="px-3 py-2 text-[12px] text-slate-400">Nenhuma tag.</div>
                )}
              </div>
            )}
          </div>
          <button onClick={adicionarTags} className="flex items-center gap-2 rounded bg-marca-400 px-5 py-2 text-sm font-medium text-white hover:bg-marca-500"><TagsIcon size={16} /> OK - Adicionar</button>
          <button onClick={() => setBarra(null)} className="flex items-center gap-2 rounded bg-status-warn px-5 py-2 text-sm font-medium text-white hover:bg-amber-500"><RotateCcw size={16} /> Cancelar</button>
        </div>
      )}

      {/* Barra: Relacao de empresas (exportacoes) */}
      {barra === 'relacao' && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button onClick={() => toast('ok', 'Em construcao: PDF')} className="flex items-center gap-2 rounded bg-marca-400 px-5 py-2 text-sm font-medium text-white hover:bg-marca-500"><Printer size={16} /> PDF</button>
          <button onClick={() => toast('ok', 'Em construcao: Excel Compacto')} className="flex items-center gap-2 rounded bg-roxo-500 px-5 py-2 text-sm font-medium text-white hover:bg-roxo-600"><Printer size={16} /> Excel Compacto</button>
          <button onClick={() => toast('ok', 'Em construcao: Excel Completo')} className="flex items-center gap-2 rounded bg-amber-400 px-5 py-2 text-sm font-medium text-white hover:bg-amber-500"><Printer size={16} /> Excel Completo</button>
          <button onClick={() => toast('ok', 'Em construcao: Excel Completo com Contatos')} className="flex items-center gap-2 rounded bg-slate-400 px-5 py-2 text-sm font-medium text-white hover:bg-slate-500"><Printer size={16} /> Excel Completo com Contatos</button>
          <button onClick={() => toast('ok', 'Em construcao: Empresas inativas em uso')} className="flex items-center gap-2 rounded bg-pink-600 px-5 py-2 text-sm font-medium text-white hover:bg-pink-700"><Printer size={16} /> Empresas inativas em uso</button>
        </div>
      )}

      {/* Barra: Exibir/Ocultar datas (filtros por data) */}
      {barra === 'datas' && (
        <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-6">
          {([
            ['aberturaDe', 'Abertura de...'], ['aberturaAte', 'Abertura ate...'],
            ['desdeDe', 'Cliente desde de...'], ['desdeAte', 'Cliente desde ate...'],
            ['ateDe', 'Cliente ate de...'], ['ateAte', 'Cliente ate ate...'],
          ] as const).map(([k, label]) => (
            <div key={k}>
              <label className="mb-0.5 block text-[11px] text-slate-500">{label}</label>
              <input type="date" className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[12px]" value={datas[k]} onChange={(e) => setDatas((d) => ({ ...d, [k]: e.target.value }))} />
            </div>
          ))}
        </div>
      )}

      {/* Barra: Exportar e-mails em bloco */}
      {barra === 'export' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className="min-w-[220px] flex-1 rounded border border-marca-300 bg-white px-2 py-2 text-[13px]" value={expDepto} onChange={(e) => setExpDepto(e.target.value)}>
            <option value="">Dptos (todos)</option>
            {departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
          </select>
          <select className="rounded border border-slate-300 bg-white px-2 py-2 text-[13px]" value={expBloco} onChange={(e) => setExpBloco(e.target.value)}>
            {['5', '15', '30', '50', '100', '300', '500'].map((n) => <option key={n} value={n}>Blocos de {n} em {n} enderecos</option>)}
          </select>
          <select className="rounded border border-slate-300 bg-white px-2 py-2 text-[13px]" value={expTipo} onChange={(e) => setExpTipo(e.target.value as typeof expTipo)}>
            <option value="nomes">Exportar enderecos e nomes</option>
            <option value="enderecos">Exportar somente enderecos</option>
          </select>
          <button onClick={() => toast('ok', 'Em construcao: exportacao de e-mails em bloco.')} className="flex items-center gap-2 rounded bg-marca-400 px-5 py-2 text-sm font-medium text-white hover:bg-marca-500"><Mail size={16} /> Exportar e-mail's</button>
          <button onClick={() => setBarra(null)} className="flex items-center gap-2 rounded bg-status-warn px-5 py-2 text-sm font-medium text-white hover:bg-amber-500"><RotateCcw size={16} /> Voltar</button>
        </div>
      )}

      {/* Filtro por motivo de cancelamento (vindo da tela de Motivos) */}
      {motivoUrl && (
        <div className="mt-2 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded bg-roxo-100 px-2.5 py-1 text-[12px] font-medium text-roxo-700">
            Motivo de cancelamento: {motivos.find((m) => m.id === motivoUrl)?.nome ?? '...'}
            <button onClick={() => navigate('/empresas')} className="text-roxo-500 hover:text-red-500">×</button>
          </span>
        </div>
      )}

      {/* +Filtros: combo com chips agrupados (Status / Grupo / Tag / Departamento) */}
      {!barra && mostrarFiltros && (
        <div className="relative mt-2">
          <div className="flex flex-wrap items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1.5">
            {chips.map((c) => (
              <span key={`${c.kind}-${c.valor}`} className="inline-flex items-center gap-1 rounded bg-fundo px-2 py-0.5 text-[12px] text-slate-600">
                <button onClick={() => removeChip(c)} className="text-slate-400 hover:text-red-500">×</button>{c.label}
              </span>
            ))}
            <input className="min-w-[120px] flex-1 text-[13px] outline-none" placeholder="Filtros..." value={comboTxt}
              onChange={(e) => { setComboTxt(e.target.value); setComboAberto(true); }}
              onFocus={() => setComboAberto(true)} onBlur={() => setTimeout(() => setComboAberto(false), 150)} />
          </div>
          {comboAberto && (
            <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded border border-slate-200 bg-white shadow-lg">
              {optsStatus.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Filtrar por Status</div>}
              {optsStatus.map((o) => (
                <button key={o.valor} onMouseDown={() => addChip({ kind: 'status', valor: o.valor, label: o.label })} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">{o.label}</button>
              ))}
              {optsContab.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Filtrar por Contabilidade</div>}
              {optsContab.map((o) => (
                <button key={o.valor} onMouseDown={() => addChip({ kind: 'contabilidade', valor: o.valor, label: `Contabilidade: ${o.label}` })} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">{o.label}</button>
              ))}
              {optsFase.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Filtrar por Onboarding</div>}
              {optsFase.map((o) => (
                <button key={o.valor} onMouseDown={() => addChip({ kind: 'fase', valor: o.valor, label: o.label })} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">{o.label}</button>
              ))}
              {optsGrupos.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Filtrar por grupos de empresa</div>}
              {optsGrupos.map((g) => (
                <button key={g.id} onMouseDown={() => addChip({ kind: 'grupo', valor: g.id, label: `Grupo: ${g.nome}` })} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">Grupo: {g.nome}</button>
              ))}
              {optsTags.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Filtrar por Tag's</div>}
              {optsTags.map((t) => (
                <button key={t.id} onMouseDown={() => addChip({ kind: 'tag', valor: t.id, label: `Tag: ${t.nome}` })} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">Tag: {t.nome}</button>
              ))}
              {optsDeptos.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">Filtrar por Departamento</div>}
              {optsDeptos.map((d) => (
                <button key={d.id} onMouseDown={() => addChip({ kind: 'departamento', valor: d.id, label: `Depto: ${d.nome}` })} className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-marca-50">Depto: {d.nome}</button>
              ))}
              {optsStatus.length + optsContab.length + optsFase.length + optsGrupos.length + optsTags.length + optsDeptos.length === 0 && (
                <div className="px-3 py-2 text-[12px] text-slate-400">Nenhum filtro encontrado.</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tabela */}
      {barra !== 'export' && (
      <div className="mt-3 overflow-hidden rounded border border-slate-200 bg-white">
        {loading ? <Spinner /> : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left align-top text-[12px] font-semibold text-marca-600">
                <th className="px-4 py-2">
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => ordenarPor('razao')} className="flex items-center gap-1 hover:underline">Razao social [ID] <ArrowUpDown size={12} /></button>
                    <span title="Empresas cadastradas (com os filtros aplicados)" className="rounded-full bg-marca-100 px-2 py-0.5 text-[11px] font-semibold text-marca-700">{lista.total}</span>
                  </div>
                  <button onClick={() => ordenarPor('fantasia')} className="mt-0.5 block font-normal text-slate-500 hover:underline">Nome Fantasia</button>
                </th>
                {onboardingMode && (
                  <th className="px-4 py-2">
                    <button onClick={() => ordenarPor('socio')} className={`flex items-center gap-1 hover:underline ${ordenar === 'socio' ? 'text-marca-700' : ''}`}>Sócio responsável <ArrowUpDown size={12} /></button>
                  </th>
                )}
                <th className="px-4 py-2">
                  <button onClick={() => ordenarPor('cnpj')} className="flex items-center gap-1 hover:underline">CNPJ <ArrowUpDown size={12} /></button>
                  <div className="font-normal text-slate-500">Telefone</div>
                </th>
                <th className="px-4 py-2">
                  <span className="flex items-center gap-1">
                    <button onClick={() => ordenarPor('cidade')} className={`hover:underline ${ordenar === 'cidade' ? 'text-marca-700' : ''}`}>Cidade</button>
                    <span className="text-slate-300">/</span>
                    <button onClick={() => ordenarPor('uf')} className={`hover:underline ${ordenar === 'uf' ? 'text-marca-700' : ''}`}>UF</button>
                    <ArrowUpDown size={12} />
                  </span>
                  <div className="flex items-center gap-1 font-normal text-slate-500">
                    Grupo de empresas
                    <button title="Cadastro de grupos" onClick={() => navigate('/empresas/grupos')} className="text-marca-500 hover:text-marca-700"><Pencil size={12} /></button>
                  </div>
                </th>
                <th className="px-4 py-2">
                  <div className="flex items-center gap-1">
                    <button onClick={() => ordenarPor('regime')} className="flex items-center gap-1 hover:underline">Regime <ArrowUpDown size={12} /></button>
                    <button title="Cadastro de regimes" onClick={() => navigate('/obrigacoes/regimes')} className="text-marca-500 hover:text-marca-700"><Pencil size={12} /></button>
                  </div>
                  <div className="flex items-center gap-1 font-normal text-slate-500">
                    Tags
                    <button title="Cadastro de tags" onClick={() => navigate('/cadastros/tags')} className="text-marca-500 hover:text-marca-700"><Pencil size={12} /></button>
                  </div>
                </th>
                <th className="px-4 py-2">
                  <button onClick={() => ordenarPor('cadastro')} className="flex items-center gap-1 hover:underline">Cadastro <ArrowUpDown size={12} /></button>
                </th>
                <th className="px-4 py-2 text-right align-top">
                  <div>[{lista.total} reg.]</div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {itensOrdenados.map((e) => (
                <Fragment key={e.id}>
                <tr className="cursor-pointer align-top hover:bg-slate-50" onClick={() => navigate(`/empresas/${e.id}`)}>
                  <td className="px-4 py-2">
                    <div className="font-medium text-marca-600">{e.razaoSocial} <span className="font-normal text-slate-400">[{e.numero ?? '-'}]</span>{!e.ativo && <span className="text-slate-400"> [inativa]</span>}{e.onboardingConcluido === false && !onboardingMode && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">em onboarding</span>}</div>
                    <div className="text-slate-500">{e.nomeFantasia ?? '—'}</div>
                  </td>
                  {onboardingMode && <td className="px-4 py-2 text-slate-700">{e.socioResponsavel || '—'}</td>}
                  <td className="px-4 py-2" onClick={(ev) => ev.stopPropagation()}>
                    <div className="flex items-center gap-1.5 text-slate-600">
                      {podeExcluir && <button title={`Apagar empresa [${e.numero ?? '-'}]`} onClick={() => excluirEmpresa(e.id, e.razaoSocial)} className="text-status-danger hover:text-red-700"><Trash2 size={14} /></button>}
                      {e.cnpj ? formatarIdent('CNPJ', e.cnpj) : '—'}
                    </div>
                    <div className="text-slate-400">{e.telefone ?? '—'}</div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="text-slate-600">{[e.cidade, e.uf].filter(Boolean).join(' / ') || '—'}</div>
                    <div className="text-slate-400">{e.grupoNome ?? 'Geral'}</div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="text-slate-600">{e.regimeNome ?? '—'}</div>
                    {!e.ativo && <div className="text-[11px] text-status-warn">(Empresa inativa)</div>}
                    {e.motivoNome && <div className="text-[11px] text-status-warn">{e.motivoNome}</div>}
                    <div className="mt-0.5 flex flex-wrap gap-1">{e.tags.map((t) => <Badge key={t.id} cor={t.cor}>{t.nome}</Badge>)}</div>
                  </td>
                  <td className="px-4 py-2 text-slate-600">{e.dataEntrada ? new Date(e.dataEntrada).toLocaleDateString('pt-BR') : '—'}</td>
                  <td className="px-4 py-2" onClick={(ev) => ev.stopPropagation()}>
                    <div className="grid w-fit grid-cols-3 gap-x-2 gap-y-1">
                      <button title="Comentarios e anotacoes gerais" onClick={() => togglePainel(e.id, 'coment')} className={`hover:opacity-70 ${expandido?.id === e.id && expandido.painel === 'coment' ? 'text-status-ok ring-2 ring-status-ok/40 rounded' : 'text-status-ok'}`}><MessageCircle size={15} /></button>
                      <button title="Tarefas agendadas" onClick={() => togglePainel(e.id, 'tarefas')} className={`hover:opacity-70 ${expandido?.id === e.id && expandido.painel === 'tarefas' ? 'text-roxo-500 ring-2 ring-roxo-500/40 rounded' : 'text-roxo-500'}`}><CheckCircle2 size={15} /></button>
                      <button title="Contatos" onClick={() => togglePainel(e.id, 'contatos')} className={`hover:opacity-70 ${expandido?.id === e.id && expandido.painel === 'contatos' ? 'text-roxo-500 ring-2 ring-roxo-500/40 rounded' : 'text-roxo-500'}`}><Users size={15} /></button>
                      <button title="Responsaveis pelos departamentos" onClick={() => togglePainel(e.id, 'resp')} className={`hover:opacity-70 ${expandido?.id === e.id && expandido.painel === 'resp' ? 'text-marca-600 ring-2 ring-marca-600/40 rounded' : 'text-marca-600'}`}><Network size={15} /></button>
                      <button title="Imprimir ficha (PDF)" onClick={() => imprimirFicha(e)} disabled={imprimindoId === e.id} className="text-slate-500 hover:opacity-70 disabled:opacity-50">{imprimindoId === e.id ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />}</button>
                      {e.nautaLeadId && <button title="Cadastrar Cobrança (copia a mensagem p/ o WhatsApp)" onClick={() => setCobrancaEmp(e)} className="text-status-ok hover:opacity-70"><Receipt size={15} /></button>}
                      {!onboardingMode && e.onboardingConcluido !== false && <button title="Devolver ao Onboarding" onClick={() => reabrirOnboarding(e)} disabled={reabrindoId === e.id} className="text-marca-500 hover:opacity-70 disabled:opacity-50">{reabrindoId === e.id ? <Loader2 size={15} className="animate-spin" /> : <Rocket size={15} />}</button>}
                      {podeEditar && <button title={e.ativo ? 'Inativar cliente (sai do onboarding, das cobranças e do CRM)' : 'Reativar cliente'} onClick={() => mudarSituacao(e)} disabled={situacaoId === e.id} className={`col-span-3 mt-1 flex items-center justify-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-white disabled:opacity-50 ${e.ativo ? 'bg-red-500 hover:bg-red-600' : 'bg-green-600 hover:bg-green-700'}`}>{situacaoId === e.id ? <Loader2 size={12} className="animate-spin" /> : <Power size={12} />}{e.ativo ? 'Inativar' : 'Reativar'}</button>}
                    </div>
                  </td>
                </tr>
                {expandido?.id === e.id && (
                  <tr className="bg-fundo">
                    <td colSpan={onboardingMode ? 7 : 6} className="border-l-4 border-marca-400 px-6 py-4" onClick={(ev) => ev.stopPropagation()}>
                      <PainelLinhaEmpresa
                        empresaId={e.id}
                        painel={expandido.painel}
                        departamentos={departamentos}
                        usuarios={usuarios}
                        podeEditar={podeEditar}
                        onFechar={() => setExpandido(null)}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
              {items.length === 0 && !loading && (
                <tr><td colSpan={onboardingMode ? 7 : 6} className="px-4 py-10 text-center text-slate-400">Nenhuma empresa encontrada.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      )}

      {/* scroll infinito: sentinela + indicador */}
      <div ref={lista.sentinelRef} />
      {lista.carregandoMais && <div className="mt-3 text-center text-[12px] text-slate-400">Carregando mais...</div>}
      {!loading && !lista.hasMore && items.length > 0 && (
        <div className="mt-3 text-center text-[11px] text-slate-400">{lista.total} empresa(s) — fim da lista</div>
      )}

    </div>
  );
}

// Painel inline expandido na linha da lista: carrega a ficha da empresa e
// reaproveita as mesmas secoes editaveis usadas na tela de consulta.
const TITULO_PAINEL: Record<'coment' | 'tarefas' | 'contatos' | 'resp', string> = {
  coment: 'Comentarios e Anotacoes gerais',
  tarefas: 'Tarefas agendadas',
  contatos: 'Contatos na empresa',
  resp: 'Responsaveis pelos departamentos',
};

function PainelLinhaEmpresa({ empresaId, painel, departamentos, usuarios, podeEditar, onFechar }: {
  empresaId: string;
  painel: 'coment' | 'tarefas' | 'contatos' | 'resp';
  departamentos: Departamento[];
  usuarios: UsuarioBasico[];
  podeEditar: boolean;
  onFechar: () => void;
}) {
  const [empresa, setEmpresa] = useState<EmpresaDetalhe | null>(null);
  const [carregando, setCarregando] = useState(true);
  function recarregar() {
    return api.get<EmpresaDetalhe>(`/empresas/${empresaId}`).then((e) => { setEmpresa(e); return e; }).catch(() => undefined);
  }
  useEffect(() => { setCarregando(true); recarregar().finally(() => setCarregando(false)); }, [empresaId]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-bold text-slate-700">{TITULO_PAINEL[painel]}</span>
        <button onClick={onFechar} className="text-[12px] text-slate-400 hover:text-slate-600">Fechar &times;</button>
      </div>
      {carregando || !empresa ? (
        <div className="py-4"><Spinner /></div>
      ) : painel === 'coment' ? (
        <SecComentarios empresa={empresa} departamentos={departamentos} onMudou={recarregar} />
      ) : painel === 'tarefas' ? (
        <SecTarefas empresa={empresa} departamentos={departamentos} />
      ) : painel === 'contatos' ? (
        <SecContatos empresa={empresa} podeEditar={podeEditar} onMudou={recarregar} />
      ) : (
        <SecResponsaveis empresa={empresa} departamentos={departamentos} usuarios={usuarios} podeEditar={podeEditar} onMudou={recarregar} />
      )}
    </div>
  );
}
