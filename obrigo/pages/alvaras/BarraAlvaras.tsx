// Nauta (14/11/2026): Alvarás sem submenus — barra das ferramentas no topo de cada tela (ver BarraFerramentas).
import type { ReactNode } from 'react';
import { LayoutDashboard, CalendarCheck, LayoutGrid, Calculator, ClipboardList } from 'lucide-react';
import BarraFerramentas, { type Secao } from '../../components/BarraFerramentas';

const SECOES: Secao[] = [
  { rota: '/alvaras', label: 'Painel', icone: LayoutDashboard },
  { rota: '/alvaras/vencimentos', label: 'Vencimentos e renovações', icone: CalendarCheck },
  { rota: '/alvaras/kanban', label: 'Kanban de legalização', icone: LayoutGrid },
  { rota: '/alvaras/calculadora', label: 'Calculadora de taxas', icone: Calculator },
  { rota: '/alvaras/referencias', label: 'Matriz, órgãos e checklists', icone: ClipboardList },
];

export default function BarraAlvaras({ children }: { children: ReactNode }) {
  return <BarraFerramentas secoes={SECOES}>{children}</BarraFerramentas>;
}
