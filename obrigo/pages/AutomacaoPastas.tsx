// 24/11/2026 (usuário): configurações da automação de pastas (robô que lê a pasta ENVIO DE DOCUMENTOS no
// computador do escritório e manda os documentos para o Obrigô) — em Acessórias › Sistema › Configurações gerais.
import { useEffect, useState } from 'react';
import { Save, RefreshCw, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth, temPermissao } from '../lib/auth';
import { useToast } from '../components/ui';

const INP = 'block w-full rounded border border-slate-300 bg-white px-2 py-1 text-[12px] text-slate-700 outline-none focus:border-marca-400 focus:ring-1 focus:ring-marca-100';
const LBL = 'mb-0.5 block text-[12px] font-medium text-slate-600';

interface Cfg {
  ativo: boolean;
  idadeMinSeg: number;
  enviarTodosResponsaveis: boolean;
  horarioEnvio: { ativo: boolean; ini: string; fim: string; diasUteis: boolean };
  naoIdentificado: 'palpite' | 'revisao';
}
interface Situacao {
  config: Cfg;
  roboAprovacao: boolean;
  envioClientesLiberado: boolean;
  robo: { recebidoEm: string; pasta: string; intervaloSeg: number | null; rodadaEm: string; lidos: number; enviados: number; ignoradosDesligado: number; erros: string[] } | null;
  tunel: { ok: boolean; detalhe: string };
  fila: { aguardandoAprovacao: number; aguardandoEnvio: number; comErro: number; revisao: number };
  ultimoDocumento: { createdAt: string; arquivoNome: string } | null;
  errosFila: { arquivoNome: string; erro: string; updatedAt: string; status: string }[];
}

const dataHora = (s?: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const minutosDesde = (s?: string | null) => (s ? Math.round((Date.now() - new Date(s).getTime()) / 60000) : null);

export default function AutomacaoPastas() {
  const { sessao } = useAuth();
  const toast = useToast();
  const pode = temPermissao(sessao, 'admin_escritorio');
  const [sit, setSit] = useState<Situacao | null>(null);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [aprovacao, setAprovacao] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  function carregar(inicial = false) {
    setAtualizando(true);
    api.get<Situacao>('/robo/automacao/situacao')
      .then((s) => { setSit(s); if (inicial) { setCfg(s.config); setAprovacao(s.roboAprovacao); } })
      .catch((e) => toast('erro', e instanceof ApiError ? e.message : 'Erro ao carregar a situação.'))
      .finally(() => setAtualizando(false));
  }
  useEffect(() => { carregar(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sit || !cfg) return <div className="text-slate-400">Carregando...</div>;
  const set = (p: Partial<Cfg>) => setCfg((c) => (c ? { ...c, ...p } : c));
  const setHor = (p: Partial<Cfg['horarioEnvio']>) => setCfg((c) => (c ? { ...c, horarioEnvio: { ...c.horarioEnvio, ...p } } : c));

  async function salvar() {
    if (!cfg) return;
    if (!aprovacao && !confirm('Sem aprovação, os documentos identificados vão para o cliente SEM ninguém conferir antes. Confirma?')) return;
    setSalvando(true);
    try {
      await api.put('/robo/automacao', { ...cfg, idadeMinSeg: Number(cfg.idadeMinSeg) || 0, roboAprovacao: aprovacao });
      toast('ok', 'Automação de pastas salva. O robô do computador lê na próxima rodada.');
      carregar();
    } catch (e) { toast('erro', e instanceof ApiError ? e.message : 'Erro ao salvar.'); }
    finally { setSalvando(false); }
  }

  const minRobo = minutosDesde(sit.robo?.recebidoEm);
  const roboOk = minRobo !== null && minRobo <= 30;

  return (
    <div className="space-y-4">
      {/* Situação */}
      <div className="rounded border border-slate-200 bg-white p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[13px] font-semibold text-slate-700">Situação agora</span>
          <button onClick={() => carregar()} className="flex items-center gap-1 text-[12px] text-marca-500 hover:text-marca-700">
            <RefreshCw size={13} className={atualizando ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          <Status ok={roboOk} titulo="Robô de pastas (computador do escritório)"
            texto={sit.robo ? `Última rodada: ${dataHora(sit.robo.recebidoEm)}${minRobo !== null ? ` (há ${minRobo} min)` : ''} — ${sit.robo.lidos} lido(s), ${sit.robo.enviados} mandado(s) ao Obrigô` : 'Ainda não mandou sinal (o robô passa a avisar a cada rodada).'} />
          <Status ok={sit.tunel.ok} titulo="Ligação com o computador (envio pelo WhatsApp)" texto={sit.tunel.detalhe} />
          <Status ok={sit.envioClientesLiberado} aviso titulo="Envio para clientes"
            texto={sit.envioClientesLiberado ? 'Liberado: o que for aprovado vai para o WhatsApp do cliente.' : 'MODO TESTE: nada vai para cliente, só para o seu WhatsApp.'} />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 text-[12px] md:grid-cols-5">
          <Num n={sit.fila.aguardandoAprovacao} t="aguardando aprovação" />
          <Num n={sit.fila.aguardandoEnvio} t="aprovados, na fila de envio" />
          <Num n={sit.fila.comErro} t="com erro / sem telefone" alerta />
          <Num n={sit.fila.revisao} t="na Revisão" alerta />
          <div className="rounded bg-slate-50 px-2 py-1.5 text-slate-500">Último documento: <b className="text-slate-700">{sit.ultimoDocumento?.arquivoNome ?? '—'}</b> {dataHora(sit.ultimoDocumento?.createdAt)}</div>
        </div>
        {(sit.robo?.erros?.length || sit.errosFila.length) ? (
          <div className="mt-2 rounded bg-amber-50 p-2 text-[11px] text-amber-800">
            <div className="mb-1 flex items-center gap-1 font-semibold"><AlertTriangle size={12} /> Erros recentes</div>
            {sit.robo?.erros?.map((e, i) => <div key={`r${i}`}>• Robô: {e}</div>)}
            {sit.errosFila.map((e, i) => <div key={`f${i}`}>• {e.arquivoNome}: {e.erro} ({dataHora(e.updatedAt)})</div>)}
          </div>
        ) : null}
      </div>

      {/* Ligar / aprovação */}
      <Bloco titulo="Ligar / desligar e aprovação">
        <Campo label="Robô de pastas (Nauta)">
          <select className={INP} value={cfg.ativo ? 'sim' : 'nao'} onChange={(e) => set({ ativo: e.target.value === 'sim' })} disabled={!pode}>
            <option value="sim">Ligado — lê a pasta e manda para o Obrigô</option>
            <option value="nao">Desligado — os documentos da Nauta ficam parados na pasta</option>
          </select>
        </Campo>
        <Campo label="Antes de ir para o cliente">
          <select className={INP} value={aprovacao ? 'sim' : 'nao'} onChange={(e) => setAprovacao(e.target.value === 'sim')} disabled={!pode}>
            <option value="sim">Precisa de aprovação (Administrativo › Entregas de documentos)</option>
            <option value="nao">Sai direto, sem aprovação</option>
          </select>
        </Campo>
      </Bloco>

      {/* Pasta e tempos */}
      <Bloco titulo="Pasta e tempos">
        <Campo label="Pasta de entrada (no computador do escritório)">
          <input className={`${INP} bg-slate-50`} value={sit.robo?.pasta || 'Meu Drive\\OUTROS\\ENVIO DE DOCUMENTOS'} readOnly />
          <p className="mt-0.5 text-[11px] text-slate-400">Pasta única da Atuan e da Nauta: por isso ela não muda por aqui.</p>
        </Campo>
        <Campo label="De quanto em quanto tempo o robô olha a pasta">
          <input className={`${INP} bg-slate-50`} value={sit.robo?.intervaloSeg ? `a cada ${sit.robo.intervaloSeg} segundos` : 'a cada 3 segundos'} readOnly />
          <p className="mt-0.5 text-[11px] text-slate-400">Compartilhado com a Atuan (só leitura).</p>
        </Campo>
        <Campo label="Quanto tempo o arquivo espera na pasta antes de ser lido (segundos)">
          <input type="number" min={0} max={3600} className={INP} value={cfg.idadeMinSeg} onChange={(e) => set({ idadeMinSeg: Number(e.target.value) })} disabled={!pode} />
          <p className="mt-0.5 text-[11px] text-slate-400">Dá tempo de o arquivo terminar de copiar / de você tirar um arquivo errado.</p>
        </Campo>
      </Bloco>

      {/* Regras de envio */}
      <Bloco titulo="Regras de envio">
        <Campo label="Para quem vai no WhatsApp do cliente">
          <select className={INP} value={cfg.enviarTodosResponsaveis ? 'todos' : 'principal'} onChange={(e) => set({ enviarTodosResponsaveis: e.target.value === 'todos' })} disabled={!pode}>
            <option value="principal">Contato principal (e todos só nos clientes marcados no CRM)</option>
            <option value="todos">Todos os responsáveis cadastrados no CRM</option>
          </select>
        </Campo>
        <Campo label="Documento que o robô não identificou com certeza">
          <select className={INP} value={cfg.naoIdentificado} onChange={(e) => set({ naoIdentificado: e.target.value as Cfg['naoIdentificado'] })} disabled={!pode}>
            <option value="palpite">Segue com o melhor palpite para aprovação (não trava)</option>
            <option value="revisao">Para na Revisão até alguém classificar</option>
          </select>
        </Campo>
        <Campo label="Horário permitido para mandar ao cliente">
          <div className="flex flex-wrap items-center gap-1">
            <select className={`${INP} w-40`} value={cfg.horarioEnvio.ativo ? 'sim' : 'nao'} onChange={(e) => setHor({ ativo: e.target.value === 'sim' })} disabled={!pode}>
              <option value="nao">Qualquer horário</option>
              <option value="sim">Só no horário:</option>
            </select>
            {cfg.horarioEnvio.ativo && (
              <>
                <input type="time" className={`${INP} w-24`} value={cfg.horarioEnvio.ini} onChange={(e) => setHor({ ini: e.target.value })} disabled={!pode} />
                <span className="text-slate-400">até</span>
                <input type="time" className={`${INP} w-24`} value={cfg.horarioEnvio.fim} onChange={(e) => setHor({ fim: e.target.value })} disabled={!pode} />
                <label className="ml-1 flex items-center gap-1 text-[12px] text-slate-600">
                  <input type="checkbox" checked={cfg.horarioEnvio.diasUteis} onChange={(e) => setHor({ diasUteis: e.target.checked })} disabled={!pode} /> só de segunda a sexta
                </label>
              </>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">Fora do horário, o que foi aprovado espera na fila e sai quando abrir.</p>
        </Campo>
      </Bloco>

      {pode && (
        <button onClick={salvar} disabled={salvando} className="flex w-full items-center justify-center gap-2 rounded-md bg-status-ok py-2.5 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-60">
          <Save size={16} /> {salvando ? 'Salvando...' : 'Salvar automação de pastas'}
        </button>
      )}
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-slate-200 pb-3">
      <div className="mb-2 text-[13px] font-semibold text-slate-700">{titulo}</div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-3">{children}</div>
    </div>
  );
}
function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className={LBL}>{label}</label>{children}</div>;
}
function Status({ ok, titulo, texto, aviso }: { ok: boolean; titulo: string; texto: string; aviso?: boolean }) {
  const Icone = ok ? CheckCircle2 : aviso ? AlertTriangle : XCircle;
  return (
    <div className={`flex gap-2 rounded border p-2 ${ok ? 'border-emerald-200 bg-emerald-50' : aviso ? 'border-amber-200 bg-amber-50' : 'border-red-200 bg-red-50'}`}>
      <Icone size={16} className={`mt-0.5 shrink-0 ${ok ? 'text-emerald-600' : aviso ? 'text-amber-600' : 'text-red-600'}`} />
      <div><div className="text-[12px] font-semibold text-slate-700">{titulo}</div><div className="text-[11px] text-slate-600">{texto}</div></div>
    </div>
  );
}
function Num({ n, t, alerta }: { n: number; t: string; alerta?: boolean }) {
  return <div className="rounded bg-slate-50 px-2 py-1.5 text-slate-500"><b className={`text-[14px] ${alerta && n > 0 ? 'text-red-600' : 'text-slate-700'}`}>{n}</b> {t}</div>;
}
