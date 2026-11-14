// Nauta (14/11/2026): MEI sem submenus — um item só no menu e, no topo de cada tela do MEI, esta barra
// (sempre no mesmo lugar) com todas as ferramentas. As telas continuam inteiras, como eram.
// Na Atuan devolve a tela sem barra (lá os submenus continuam).
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, FilePlus, CalendarCheck, Receipt, BarChart3, Calculator } from 'lucide-react';
import { useEhNauta } from '../../lib/auth';

const SECOES = [
  { rota: '/mei', label: 'Painel MEI', icone: LayoutDashboard },
  { rota: '/mei/lancamentos', label: 'Lançamentos', icone: FilePlus },
  { rota: '/mei/das', label: 'DAS e DASN', icone: CalendarCheck },
  { rota: '/mei/debitos', label: 'Débitos e parcelamento', icone: Receipt },
  { rota: '/mei/dre', label: 'DRE', icone: BarChart3 },
  { rota: '/mei/calculadora', label: 'Calculadora e guia', icone: Calculator },
];

export default function BarraMei({ children }: { children: ReactNode }) {
  const ehNauta = useEhNauta();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (!ehNauta) return <>{children}</>;
  const atual = SECOES.slice().reverse().find((s) => pathname.endsWith(s.rota) || pathname.includes(s.rota + '/'))?.rota ?? '/mei';
  const base = 'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold transition whitespace-nowrap';
  return (
    <div className="-m-6 min-h-full bg-fundo">
      <div className="flex flex-wrap justify-end gap-1.5 px-4 pt-4 print:hidden">
        {SECOES.map((s) => (
          <button key={s.rota} type="button" onClick={() => navigate(s.rota)}
            className={`${base} ${atual === s.rota ? 'bg-marca-500 text-white' : 'border border-slate-300 bg-white text-slate-500 hover:bg-slate-100'}`}>
            <s.icone size={15} /> {s.label}
          </button>
        ))}
      </div>
      {/* as telas do MEI começam com -m-6; este p-6 devolve o espaço para elas ficarem logo abaixo da barra */}
      <div className="p-6 print:p-0">{children}</div>
    </div>
  );
}
