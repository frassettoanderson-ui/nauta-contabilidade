// Nauta (14/11/2026): Alvarás sem submenus — barra das ferramentas no topo de cada tela (ver BarraFerramentas).
import type { ReactNode } from 'react';
import { LayoutDashboard, CalendarCheck, LayoutGrid } from 'lucide-react';
import BarraFerramentas, { type Secao } from '../../components/BarraFerramentas';

// 14/11/2026: Calculadora de taxas e Matriz/órgãos/checklists saíram da barra da Nauta (telas intactas)
const SECOES: Secao[] = [
  { rota: '/alvaras', label: 'Painel', icone: LayoutDashboard },
  { rota: '/alvaras/vencimentos', label: 'Vencimentos e renovações', icone: CalendarCheck },
  { rota: '/alvaras/kanban', label: 'Kanban de legalização', icone: LayoutGrid },
];

export default function BarraAlvaras({ children }: { children: ReactNode }) {
  return <BarraFerramentas secoes={SECOES}>{children}</BarraFerramentas>;
}
