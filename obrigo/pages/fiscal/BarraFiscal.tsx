// Nauta (16/11/2026): Situação Fiscal (e-CAC) sem submenus — barra das 6 ferramentas no topo de cada tela (ver BarraFerramentas).
import type { ReactNode } from 'react';
import { Building2, UploadCloud, CalendarCheck, FileText, FileSearch, CheckCircle } from 'lucide-react';
import BarraFerramentas, { type Secao } from '../../components/BarraFerramentas';

const SECOES: Secao[] = [
  { rota: '/fiscal/empresas', label: 'Empresas', icone: Building2 },
  { rota: '/fiscal/puxar', label: 'Puxar do e-CAC', icone: UploadCloud },
  { rota: '/fiscal/eventos', label: 'Eventos futuros (Simples)', icone: CalendarCheck },
  { rota: '/fiscal/cliente', label: 'Painel Fiscal do cliente', icone: FileText },
  { rota: '/fiscal/acessos', label: 'Relatório de acessos', icone: FileSearch },
  { rota: '/fiscal/optantes', label: 'Consulta de optantes', icone: CheckCircle },
];

export default function BarraFiscal({ children }: { children: ReactNode }) {
  return <BarraFerramentas secoes={SECOES}>{children}</BarraFerramentas>;
}
