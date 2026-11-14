// Nauta (14/11/2026): filtro e pesquisa dos Vencimentos refeitos — pesquisa que ignora acento e maiúscula,
// acha por CNPJ (só números ou formatado), aceita várias palavras; filtros em botões com a contagem de cada um.
import { useMemo, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { diasAte, nomeLic, situacaoEfetiva, type Licenca } from './comum';

export interface FiltroV { q: string; validade: string; situacao: string; tipo: string; extra: string; inativas: boolean }
export const FILTRO_V_VAZIO: FiltroV = { q: '', validade: '', situacao: '', tipo: '', extra: '', inativas: false };

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/�/g, '').toLowerCase();
// "Vigilância Sanitária" gravada com acento quebrado vira a mesma opção
const tipoDe = (l: Licenca) => (/vigil/i.test(l.tipo) ? 'Vigilância Sanitária' : l.tipo);

const VALIDADES: { v: string; t: string; ok: (d: number | null) => boolean }[] = [
  { v: 'venc', t: 'Vencidas', ok: (d) => d !== null && d < 0 },
  { v: '30', t: 'Vencem em 30 dias', ok: (d) => d !== null && d >= 0 && d <= 30 },
  { v: '60', t: 'Em 60 dias', ok: (d) => d !== null && d >= 0 && d <= 60 },
  { v: '90', t: 'Em 90 dias', ok: (d) => d !== null && d >= 0 && d <= 90 },
  { v: 'sem', t: 'Sem validade', ok: (d) => d === null },
];
const EXTRAS: { v: string; t: string; ok: (l: Licenca) => boolean }[] = [
  { v: 'semEmpresa', t: 'Sem empresa vinculada', ok: (l) => !l.empresaId },
  { v: 'comObs', t: 'Com observação', ok: (l) => !!l.observacao?.trim() },
  { v: 'semObs', t: 'Sem observação', ok: (l) => !l.observacao?.trim() },
];

function passa(l: Licenca, f: FiltroV, ignorar?: keyof FiltroV): boolean {
  if (!f.inativas && l.inativo) return false;
  if (ignorar !== 'q' && f.q.trim()) {
    const alvo = norm([nomeLic(l), l.empresa?.cnpj, l.tipo, l.orgao, l.protocolo, l.observacao, situacaoEfetiva(l)].filter(Boolean).join(' '));
    const digitos = (l.empresa?.cnpj ?? '').replace(/\D/g, '') + ' ' + (l.protocolo ?? '').replace(/\D/g, '');
    for (const p of norm(f.q).split(/\s+/).filter(Boolean)) {
      const pd = p.replace(/\D/g, '');
      const soNumero = pd.length >= 3 && pd.length === p.replace(/[.\-/]/g, '').length;
      if (!alvo.includes(p) && !(soNumero && digitos.includes(pd))) return false;
    }
  }
  if (ignorar !== 'validade' && f.validade && !VALIDADES.find((x) => x.v === f.validade)!.ok(diasAte(l.validade))) return false;
  if (ignorar !== 'situacao' && f.situacao && situacaoEfetiva(l) !== f.situacao) return false;
  if (ignorar !== 'tipo' && f.tipo && tipoDe(l) !== f.tipo) return false;
  if (ignorar !== 'extra' && f.extra && !EXTRAS.find((x) => x.v === f.extra)!.ok(l)) return false;
  return true;
}
export const filtrarV = (ls: Licenca[], f: FiltroV) => ls.filter((l) => passa(l, f));

function Chip({ on, n, onClick, children }: { on: boolean; n: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={!on && n === 0}
      className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition disabled:opacity-40 ${on ? 'border-marca-500 bg-marca-500 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-marca-400 hover:text-marca-600'}`}>
      {children}<span className={`rounded-full px-1.5 text-[11px] ${on ? 'bg-white/25' : 'bg-slate-100 text-slate-500'}`}>{n}</span>
    </button>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1.5"><span className="w-20 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{titulo}</span>{children}</div>;
}

export default function FiltroVencimentos({ licencas, f, setF, total }: { licencas: Licenca[]; f: FiltroV; setF: (f: FiltroV) => void; total: number }) {
  const conta = (campo: keyof FiltroV, ok: (l: Licenca) => boolean) => licencas.filter((l) => passa(l, f, campo) && ok(l)).length;
  const situacoes = useMemo(() => [...new Set(licencas.map(situacaoEfetiva))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [licencas]);
  const tipos = useMemo(() => [...new Set(licencas.map(tipoDe))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [licencas]);
  const ativo = !!(f.q || f.validade || f.situacao || f.tipo || f.extra || f.inativas);
  const alterna = (campo: 'validade' | 'situacao' | 'tipo' | 'extra', v: string) => setF({ ...f, [campo]: f[campo] === v ? '' : v });
  return (
    <div className="mb-3 space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[280px] flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-marca-400" />
          <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })}
            placeholder="Pesquisar empresa, CNPJ, protocolo, órgão ou observação…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-9 text-[14px] outline-none focus:border-marca-500" />
          {f.q && <button type="button" onClick={() => setF({ ...f, q: '' })} title="Limpar pesquisa" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"><X size={16} /></button>}
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-slate-600">
          <input type="checkbox" className="accent-marca-600" checked={f.inativas} onChange={(e) => setF({ ...f, inativas: e.target.checked })} /> Mostrar empresas inativas
        </label>
        {ativo && <button type="button" onClick={() => setF(FILTRO_V_VAZIO)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-100">Limpar filtros</button>}
        <span className="text-[12px] text-slate-500"><b className="text-slate-700">{total}</b> resultado(s)</span>
      </div>
      <Grupo titulo="Validade">{VALIDADES.map((x) => <Chip key={x.v} on={f.validade === x.v} n={conta('validade', (l) => x.ok(diasAte(l.validade)))} onClick={() => alterna('validade', x.v)}>{x.t}</Chip>)}</Grupo>
      <Grupo titulo="Licença">{tipos.map((t) => <Chip key={t} on={f.tipo === t} n={conta('tipo', (l) => tipoDe(l) === t)} onClick={() => alterna('tipo', t)}>{t}</Chip>)}</Grupo>
      <Grupo titulo="Situação">{situacoes.map((s) => <Chip key={s} on={f.situacao === s} n={conta('situacao', (l) => situacaoEfetiva(l) === s)} onClick={() => alterna('situacao', s)}>{s}</Chip>)}</Grupo>
      <Grupo titulo="Outros">{EXTRAS.map((x) => <Chip key={x.v} on={f.extra === x.v} n={conta('extra', x.ok)} onClick={() => alterna('extra', x.v)}>{x.t}</Chip>)}</Grupo>
    </div>
  );
}
