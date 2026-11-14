// Nauta (14/11/2026): MEI sem submenus — barra das ferramentas no topo de cada tela do MEI (ver BarraFerramentas).
import type { ReactNode } from 'react';
import { LayoutDashboard, FilePlus, CalendarCheck, Receipt, BarChart3, Calculator } from 'lucide-react';
import BarraFerramentas, { type Secao } from '../../components/BarraFerramentas';

const SECOES: Secao[] = [
  { rota: '/mei', label: 'Painel MEI', icone: LayoutDashboard },
  { rota: '/mei/lancamentos', label: 'Lançamentos', icone: FilePlus },
  { rota: '/mei/das', label: 'DAS e DASN', icone: CalendarCheck },
  { rota: '/mei/debitos', label: 'Débitos e parcelamento', icone: Receipt },
  { rota: '/mei/dre', label: 'DRE', icone: BarChart3 },
  { rota: '/mei/calculadora', label: 'Calculadora e guia', icone: Calculator },
];

export default function BarraMei({ children }: { children: ReactNode }) {
  return <BarraFerramentas secoes={SECOES}>{children}</BarraFerramentas>;
}
