// Administrativo › Entregas de documentos para escritórios fora da Atuan (Nauta) — 13/11/2026.
// Fluxo no servidor do Obrigô: a equipe solta o PDF na pasta "GUIAS A ENVIAR NAUTA" → o robô identifica empresa,
// obrigação e competência → aparece aqui. "Aceitar e enviar" = baixa na lista de entregas + guia anexada +
// envio pelo WhatsApp do escritório (Elliza no PC). PC desligado: fica "aguardando envio" e sai sozinho depois.
// 25/11/2026: o que o robô não reconhecer chega aqui como "A CLASSIFICAR" — escolha o tipo no campo e aprove (sem Revisão).
// 02/12/2026: o commit do aviso de guia vencida (26/11) apagou sem querer o campo de tipo/competência — devolvido, com o aviso mantido.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eye, Loader2, RefreshCw, RotateCw, Search, X } from 'lucide-react';
import { api, BASE, getAccessToken } from '../../lib/api';
import { useToast } from '../../components/ui';
import { erroMsg } from '../societario/modais';

type Status = 'AGUARDANDO_APROVACAO' | 'RECUSADO' | 'AGUARDANDO_ENVIO' | 'ENVIADO' | 'SEM_TELEFONE' | 'ERRO';
interface Envio {
  id: string; status: Status; obrigacaoNome: string; competenciaAno: number; competenciaMes: number; arquivoNome: string;
  legenda?: string | null; erro?: string | null; tentativas: number; fones: string[]; createdAt: string; aprovadoEm?: string | null;
  enviadoEm?: string | null; motivoRecusa?: string | null; vencimento?: string | null; vencida?: boolean; empresa: { razaoSocial: string; nomeFantasia?: string | null; numero?: number | null };
}
interface Lista { itens: Envio[]; contagem: Partial<Record<Status, number>>; liberado?: boolean }

const INTERVALO = 20000;
const BADGE = 'inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold';
const comp = (e: Envio) => `${String(e.competenciaMes).padStart(2, '0')}/${e.competenciaAno}`;
const quando = (s?: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const nomeEmp = (e: Envio) => e.empresa.nomeFantasia || e.empresa.razaoSocial;
const ROTULO: Record<Status, [string, string]> = {
  AGUARDANDO_APROVACAO: ['Esperando aprovação', 'bg-amber-100 text-amber-700'],
  AGUARDANDO_ENVIO: ['Aguardando envio', 'bg-sky-100 text-sky-700'],
  ENVIADO: ['Enviado', 'bg-emerald-100 text-emerald-700'],
  SEM_TELEFONE: ['Cliente sem WhatsApp', 'bg-red-100 text-red-700'],
  ERRO: ['Falhou', 'bg-red-100 text-red-700'],
  RECUSADO: ['Não enviado', 'bg-slate-200 text-slate-600'],
};

export default function GuiasAprovar() {
  const toast = useToast();
  const [dados, setDados] = useState<Lista | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const ocupadoRef = useRef(false);
  // 25/11/2026 (usuário): campo para escolher o TIPO (obrigação) e a competência antes de aprovar
  const [tipos, setTipos] = useState<string[]>([]);
  const [edit, setEdit] = useState<Record<string, { tipo: string; comp: string; outro?: string; legenda?: string }>>({});
  // 03/12/2026 (usuário): tipo OUTRO → campo para escrever o tipo (só letra MAIÚSCULA)
  const OUTRO = 'OUTRO';
  // 03/12/2026 (usuário): no OUTRO abre também a mensagem ao cliente, com sugestão pronta (acompanha o tipo e a competência até ser editada)
  const sugestao = (v: { comp: string; outro?: string }) => {
    const t = (v.outro ?? '').trim().toLowerCase(); const [a, m] = v.comp.split('-');
    return `📄 *${t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Documento'}*${a && m ? ` (${m}/${a})` : ''}
Segue o documento. Qualquer dúvida, estamos à disposição.`;
  };
  const soMaiusculas = (t: string) => t.toUpperCase().replace(/[^A-ZÀ-Ý0-9 º°ª./-]/g, '').replace(/\s{2,}/g, ' ');
  useEffect(() => { api.get<string[]>('/envios-documentos/tipos').then(setTipos).catch(() => undefined); }, []);
  const valor = (e: Envio) => edit[e.id] ?? { tipo: e.obrigacaoNome, comp: `${e.competenciaAno}-${String(e.competenciaMes).padStart(2, '0')}` };
  const aClassificar = (e: Envio) => !valor(e).tipo || valor(e).tipo === 'A CLASSIFICAR';

  const carregar = useCallback(async () => {
    if (ocupadoRef.current) return;
    try { setDados(await api.get<Lista>('/envios-documentos')); setErro(null); }
    catch (e) { setErro(erroMsg(e)); }
  }, []);
  useEffect(() => { carregar(); const t = setInterval(carregar, INTERVALO); return () => clearInterval(t); }, [carregar]);

  async function acao(e: Envio, tipo: 'aprovar' | 'recusar' | 'reenviar') {
    if (tipo === 'recusar' && !confirm(`Não enviar ${e.obrigacaoNome} (${comp(e)}) de ${nomeEmp(e)}?\n\nO documento sai da fila, não vai ao cliente e a obrigação continua em aberto.`)) return;
    ocupadoRef.current = true; setOcupado(e.id);
    try {
      if (tipo === 'reenviar') await api.post(`/envios-documentos/${e.id}/reenviar`, {});
      else if (tipo === 'aprovar') {
        const v = valor(e);
        if (!v.tipo || v.tipo === 'A CLASSIFICAR') { toast('erro', 'Escolha o tipo do documento antes de aprovar.'); return; }
        if (v.tipo === OUTRO && !(v.outro ?? '').trim()) { toast('erro', 'Escreva o tipo do documento (campo ao lado de OUTRO).'); return; }
        const [ano, mes] = v.comp.split('-').map(Number);
        await api.post(`/envios-documentos/${e.id}/decidir`, v.tipo === OUTRO
          ? { acao: 'aprovar', tipoOutro: (v.outro ?? '').trim(), competenciaAno: ano, competenciaMes: mes, legenda: (v.legenda ?? sugestao(v)).trim() }
          : { acao: 'aprovar', obrigacaoNome: v.tipo, competenciaAno: ano, competenciaMes: mes });
      } else await api.post(`/envios-documentos/${e.id}/decidir`, { acao: tipo });
      toast('ok', tipo === 'aprovar' ? 'Aceito: baixa feita e envio a caminho do cliente.' : tipo === 'recusar' ? 'Não será enviado.' : 'Vou tentar enviar de novo.');
    } catch (err) { toast('erro', erroMsg(err)); }
    finally { ocupadoRef.current = false; setOcupado(null); carregar(); }
  }

  // O PDF vem pela API (precisa do login): abre como blob numa aba nova
  async function abrir(e: Envio) {
    const aba = window.open('', '_blank');
    try {
      const r = await fetch(`${BASE}/envios-documentos/${e.id}/arquivo`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message || 'Não foi possível abrir o arquivo.');
      const url = URL.createObjectURL(await r.blob());
      if (aba) aba.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { aba?.close(); toast('erro', erroMsg(err)); }
  }

  const itens = dados?.itens ?? [];
  // 09/12/2026 (usuário): "organize as guias no obrigo pelo nome da empresa" — aprovação em ordem alfabética da empresa
  const pend = itens.filter((e) => e.status === 'AGUARDANDO_APROVACAO')
    .sort((x, y) => nomeEmp(x).localeCompare(nomeEmp(y), 'pt-BR', { sensitivity: 'base' }) || (x.arquivoNome || '').localeCompare(y.arquivoNome || ''));
  // 04/12/2026 (usuário: "não apareceu o do Marcos" / "2 com problema no envio"): com problema (erro, sem telefone) ou
  // aguardando envio ficam SEMPRE no topo, mesmo sendo antigos; depois os últimos 60 decididos
  const ehProblema = (e: Envio) => e.status === 'ERRO' || e.status === 'SEM_TELEFONE' || e.status === 'AGUARDANDO_ENVIO';
  const problemas = (dados?.contagem.ERRO ?? 0) + (dados?.contagem.SEM_TELEFONE ?? 0);
  const aguardandoEnvio = dados?.contagem.AGUARDANDO_ENVIO ?? 0;

  return (
    <div className="-m-6 min-h-full space-y-3 bg-fundo p-5 text-[13px]">
      <div className="rounded border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-800">Entregas de documentos — guias para aprovar</h1>
            <p className="text-slate-500">Solte os PDFs na pasta <b>OUTROS › ENVIO DE DOCUMENTOS</b>. O robô identifica a empresa e o tipo e traz para cá. Confira o <b>tipo</b> e a <b>competência</b> (dá para trocar) e aceite: a obrigação recebe baixa e o documento vai ao cliente pelo WhatsApp.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={carregar} className="flex items-center gap-2 rounded border border-slate-300 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={14} /> Atualizar</button>
          </div>
        </div>
        {dados && !dados.liberado && (
          <div className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800">
            🧪 <b>Modo teste:</b> ao aceitar, a obrigação recebe baixa normalmente, mas a guia vai <b>só para o seu WhatsApp</b> (com o aviso de para quem iria). <b>Nada é enviado aos clientes</b> até o envio ser liberado.
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {erro ? <span className={`${BADGE} bg-red-100 text-red-700`}>{erro}</span>
            : !dados ? <span className="text-slate-400">Carregando…</span>
            : <>
                {pend.length ? <span className={`${BADGE} bg-amber-100 text-amber-700`}>{pend.length} esperando aprovação</span>
                  : <span className={`${BADGE} bg-emerald-100 text-emerald-700`}>Nada esperando aprovação</span>}
                {aguardandoEnvio > 0 && <span className={`${BADGE} bg-sky-100 text-sky-700`}>{aguardandoEnvio} aguardando envio (o computador do escritório envia assim que estiver ligado)</span>}
                {problemas > 0 && <span className={`${BADGE} bg-red-100 text-red-700`}>{problemas} com problema no envio</span>}
              </>}
        </div>
      </div>

      {pend.map((e) => (
        <div key={e.id} className={`rounded border bg-white p-4 ${aClassificar(e) ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200'}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-semibold text-slate-800">{nomeEmp(e)}{e.empresa.numero ? <span className="ml-1 text-[12px] font-normal text-slate-400">#{e.empresa.numero}</span> : null}</h3>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-slate-500">
                <label className="flex items-center gap-1">Tipo:
                  <select value={valor(e).tipo} onChange={(ev) => setEdit((m) => ({ ...m, [e.id]: { ...valor(e), tipo: ev.target.value } }))}
                    className={`rounded border px-1.5 py-0.5 text-[12px] ${aClassificar(e) ? 'border-amber-400 bg-amber-50 font-semibold text-amber-800' : 'border-slate-300 text-slate-700'}`}>
                    {aClassificar(e) && <option value="A CLASSIFICAR">⚠️ escolha o tipo…</option>}
                    {!tipos.includes(e.obrigacaoNome) && e.obrigacaoNome !== 'A CLASSIFICAR' && <option value={e.obrigacaoNome}>{e.obrigacaoNome}</option>}
                    {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
                    <option value={OUTRO}>OUTRO (escrever o tipo)</option>
                  </select>
                </label>
                {valor(e).tipo === OUTRO && (
                  <input autoFocus value={valor(e).outro ?? ''} placeholder="ESCREVA O TIPO" maxLength={80}
                    onChange={(ev) => setEdit((m) => ({ ...m, [e.id]: { ...valor(e), outro: soMaiusculas(ev.target.value) } }))}
                    className="w-56 rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[12px] font-semibold uppercase text-slate-800" />
                )}
                {valor(e).tipo === OUTRO && (
                  <label className="flex w-full flex-col gap-1">Mensagem ao cliente (pode editar):
                    <textarea rows={3} maxLength={2000} value={valor(e).legenda ?? sugestao(valor(e))}
                      onChange={(ev) => setEdit((m) => ({ ...m, [e.id]: { ...valor(e), legenda: ev.target.value } }))}
                      className="w-full max-w-xl rounded border border-amber-400 bg-amber-50 px-2 py-1 text-[12px] text-slate-800" />
                  </label>
                )}
                <label className="flex items-center gap-1">Competência:
                  <input type="month" value={valor(e).comp} onChange={(ev) => setEdit((m) => ({ ...m, [e.id]: { ...valor(e), comp: ev.target.value } }))}
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[12px] text-slate-700" />
                </label>
                {e.vencimento ? <span>· vencimento {e.vencimento}</span> : null}
                <span>· chegou em {quando(e.createdAt)}</span>
                {aClassificar(e) && <span className={`${BADGE} bg-amber-100 text-amber-800`}>o robô não reconheceu o tipo</span>}
              </div>
              {/* 03/12/2026: o robô não segura mais por suspeita — manda para cá com o alerta (EnvioDocumento.erro) */}
              {e.status === 'AGUARDANDO_APROVACAO' && e.erro && <p className="mt-1 rounded border border-red-300 bg-red-50 px-2 py-1 font-semibold text-red-700">{e.erro}</p>}
              {e.vencida && <p className="mt-1 rounded border border-red-300 bg-red-50 px-2 py-1 font-semibold text-red-700">⚠ GUIA VENCIDA em {e.vencimento} — confira antes de aprovar (talvez precise emitir de novo).</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button onClick={() => acao(e, 'aprovar')} disabled={!!ocupado} className="flex items-center gap-1.5 rounded bg-status-ok px-3 py-1.5 font-medium text-white hover:bg-emerald-600 disabled:opacity-50">
                {ocupado === e.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {dados?.liberado ? 'Aceitar e enviar' : 'Aceitar (teste)'}
              </button>
              <button onClick={() => acao(e, 'recusar')} disabled={!!ocupado} className="flex items-center gap-1.5 rounded bg-status-danger px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"><X size={14} /> Não enviar</button>
            </div>
          </div>
          <div className="mt-2">
            {/* 04/12/2026 (usuário): "quero visualizar o documento antes de entregar" */}
            <button onClick={() => abrir(e)} className="flex items-center gap-1.5 rounded border border-marca-300 bg-marca-50 px-2.5 py-1 font-medium text-marca-700 hover:bg-marca-100">
              <Eye size={13} /> Ver documento <span className="font-normal text-slate-500">· {e.arquivoNome}</span>
            </button>
          </div>
        </div>
      ))}

      <Historico problemas={itens.filter(ehProblema)} abrir={abrir} reenviar={(e) => acao(e, 'reenviar')} ocupado={ocupado} atualizar={dados} />
    </div>
  );
}

// 04/12/2026 (usuário): "quero visualizar o documento antes de entregar, e também depois; preciso de uma confirmação de
// leitura nessa página, e filtro para quando eu precisar encontrar algo que foi entregue, não se limitando só aos 60".
// Histórico paginado no servidor (/envios-documentos/historico) + leitura pelo WhatsApp (/envios-documentos/leitura).
type Leitura = Record<string, Record<string, string>>;
const LEIT: Record<string, [string, string, string]> = {
  lido: ['✓✓ Lido', 'text-sky-600', 'O cliente abriu a mensagem no WhatsApp'],
  entregue: ['✓✓ Entregue', 'text-slate-600', 'Chegou no celular do cliente, ainda não foi aberto'],
  enviado: ['✓ Enviado', 'text-slate-400', 'Saiu do WhatsApp do escritório, ainda não chegou no celular'],
  falhou: ['✗ Falhou', 'text-red-600', 'O WhatsApp marcou erro nesta mensagem'],
  nao_achado: ['— sem confirmação', 'text-slate-400', 'Não achei a mensagem no WhatsApp do escritório (enviado por outro número ou antes do histórico)'],
};
const FILTROS: [string, string][] = [['', 'Todas as situações'], ['ENVIADO', 'Enviados'], ['AGUARDANDO_ENVIO', 'Aguardando envio'], ['ERRO,SEM_TELEFONE', 'Com problema'], ['RECUSADO', 'Não enviados']];

function Historico({ problemas, abrir, reenviar, ocupado, atualizar }: {
  problemas: Envio[]; abrir: (e: Envio) => void; reenviar: (e: Envio) => void; ocupado: string | null; atualizar: unknown;
}) {
  const [busca, setBusca] = useState(''); const [buscaFeita, setBuscaFeita] = useState('');
  const [status, setStatus] = useState(''); const [de, setDe] = useState(''); const [ate, setAte] = useState('');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ itens: Envio[]; total: number; porPagina: number } | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [leitura, setLeitura] = useState<Leitura>({});
  const filtrando = !!(buscaFeita || status || de || ate);

  useEffect(() => { const t = setTimeout(() => { setBuscaFeita(busca.trim()); setPagina(1); }, 400); return () => clearTimeout(t); }, [busca]);
  useEffect(() => {
    let vivo = true; setCarregando(true);
    const qs = new URLSearchParams({ pagina: String(pagina), porPagina: '50' });
    if (buscaFeita) qs.set('busca', buscaFeita); if (status) qs.set('status', status); if (de) qs.set('de', de); if (ate) qs.set('ate', ate);
    api.get<{ itens: Envio[]; total: number; porPagina: number }>(`/envios-documentos/historico?${qs}`)
      .then((r) => { if (!vivo) return; setRes(r);
        const ids = r.itens.filter((e) => e.status === 'ENVIADO').map((e) => e.id);
        if (ids.length) api.post<Leitura>('/envios-documentos/leitura', { ids }).then((l) => vivo && setLeitura((m) => ({ ...m, ...l }))).catch(() => undefined);
      })
      .catch(() => undefined).finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
  }, [buscaFeita, status, de, ate, pagina, atualizar]);

  const lista = res?.itens ?? [];
  // sem filtro, na 1ª página: os com problema ficam no topo (mesmo antigos)
  const linhas = !filtrando && pagina === 1 ? [...problemas, ...lista.filter((e) => !problemas.some((p) => p.id === e.id))] : lista;
  const paginas = res ? Math.max(1, Math.ceil(res.total / res.porPagina)) : 1;
  const INP = 'rounded border border-slate-300 px-2 py-1 text-[12px] text-slate-700';

  return (
    <div className="rounded border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h3 className="font-semibold text-slate-800">Já decididos</h3>
        <p className="text-slate-500">Todos os documentos já decididos. Busque por empresa, documento, arquivo, CNPJ/CPF ou telefone. A coluna <b>Leitura</b> mostra o que o WhatsApp do cliente confirmou.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="relative"><Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={busca} onChange={(ev) => setBusca(ev.target.value)} placeholder="Empresa, documento, CNPJ, telefone…" className={`${INP} w-72 pl-7`} /></label>
          <select value={status} onChange={(ev) => { setStatus(ev.target.value); setPagina(1); }} className={INP}>
            {FILTROS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
          <label className="flex items-center gap-1 text-slate-500">de <input type="date" value={de} onChange={(ev) => { setDe(ev.target.value); setPagina(1); }} className={INP} /></label>
          <label className="flex items-center gap-1 text-slate-500">até <input type="date" value={ate} onChange={(ev) => { setAte(ev.target.value); setPagina(1); }} className={INP} /></label>
          {filtrando && <button onClick={() => { setBusca(''); setBuscaFeita(''); setStatus(''); setDe(''); setAte(''); setPagina(1); }} className="text-[12px] text-marca-600 hover:underline">limpar filtros</button>}
          <span className="ml-auto text-[12px] text-slate-500">{carregando ? <Loader2 size={13} className="inline animate-spin" /> : res ? `${res.total} documento(s)` : ''}</span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-[12px] font-semibold text-marca-600">
            <th className="px-4 py-2">Empresa</th><th className="px-4 py-2">Documento</th><th className="px-4 py-2">Situação</th><th className="px-4 py-2">Leitura</th><th className="px-4 py-2">Quando</th><th className="px-4 py-2"></th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!res ? <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">Carregando…</td></tr>
              : linhas.length === 0 ? <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">Nada encontrado.</td></tr>
              : linhas.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2 text-slate-700">{nomeEmp(e)}</td>
                  <td className="px-4 py-2 text-slate-600">{e.obrigacaoNome} · {comp(e)}<div className="text-[11px] text-slate-400">{e.arquivoNome}</div></td>
                  <td className="px-4 py-2">
                    <span className={`${BADGE} ${ROTULO[e.status][1]}`}>{ROTULO[e.status][0]}</span>
                    {(e.status === 'ERRO' || e.status === 'SEM_TELEFONE' || (e.status === 'AGUARDANDO_ENVIO' && e.erro)) && <div className="mt-0.5 text-[11px] text-slate-500">{e.erro}</div>}
                    {e.status === 'ENVIADO' && e.erro && <div className="mt-0.5 text-[11px] font-semibold text-amber-700">{e.erro}</div>}
                    {e.status === 'RECUSADO' && e.motivoRecusa && <div className="mt-0.5 text-[11px] text-slate-500">{e.motivoRecusa}</div>}
                  </td>
                  <td className="px-4 py-2 text-[11px]">
                    {e.status !== 'ENVIADO' ? <span className="text-slate-300">—</span>
                      : e.fones.map((f) => { const st = leitura[e.id]?.[f.replace(/\D/g, '')]; const r = st ? LEIT[st] : null;
                        return <div key={f} title={r?.[2] ?? 'Consultando o WhatsApp do escritório…'}><span className="text-slate-500">{f}</span> <span className={`font-semibold ${r?.[1] ?? 'text-slate-300'}`}>{r?.[0] ?? '…'}</span></div>; })}
                  </td>
                  <td className="px-4 py-2 text-slate-500">{quando(e.enviadoEm || e.aprovadoEm || e.createdAt)}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    <button onClick={() => abrir(e)} title="Ver o documento" className="mr-1 inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[12px] text-slate-600 hover:bg-slate-50"><Eye size={12} /> Ver</button>
                    {(e.status === 'ERRO' || e.status === 'SEM_TELEFONE' || e.status === 'AGUARDANDO_ENVIO') && (
                      <button onClick={() => reenviar(e)} disabled={!!ocupado} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[12px] text-slate-600 hover:bg-slate-50 disabled:opacity-50"><RotateCw size={12} /> Tentar agora</button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {res && paginas > 1 && (
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-2 text-[12px] text-slate-600">
          <button disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)} className="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40">‹ anterior</button>
          <span>página {pagina} de {paginas}</span>
          <button disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)} className="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40">próxima ›</button>
        </div>
      )}
    </div>
  );
}
