// Nauta (14/11/2026): módulos sem submenus (MEI, Alvarás) — um item só no menu e, no topo de cada tela do
// módulo, esta barra (sempre no mesmo lugar, à direita) com todas as ferramentas. As telas continuam inteiras.
// Na Atuan devolve a tela sem barra (lá os submenus continuam).
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { useEhNauta } from '../lib/auth';

export interface Secao { rota: string; label: string; icone: LucideIcon }

export default function BarraFerramentas({ secoes, children }: { secoes: Secao[]; children: ReactNode }) {
  const ehNauta = useEhNauta();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (!ehNauta) return <>{children}</>;
  // a seção mais específica que casa com a URL (a 1ª da lista é a raiz do módulo)
  const atual = secoes.slice(1).find((s) => pathname.endsWith(s.rota) || pathname.includes(s.rota + '/'))?.rota ?? secoes[0].rota;
  const base = 'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold transition whitespace-nowrap';
  return (
    <div className="-m-6 min-h-full bg-fundo">
      <div className="flex flex-wrap justify-end gap-1.5 px-4 pt-4 print:hidden">
        {secoes.map((s) => (
          <button key={s.rota} type="button" onClick={() => navigate(s.rota)}
            className={`${base} ${atual === s.rota ? 'bg-marca-500 text-white' : 'border border-slate-300 bg-white text-slate-500 hover:bg-slate-100'}`}>
            <s.icone size={15} /> {s.label}
          </button>
        ))}
      </div>
      {/* as telas começam com -m-6; este p-6 devolve o espaço para elas ficarem logo abaixo da barra */}
      <div className="p-6 print:p-0">{children}</div>
    </div>
  );
}
