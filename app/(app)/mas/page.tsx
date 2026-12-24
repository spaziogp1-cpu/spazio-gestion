import type { Metadata } from 'next';
import { puedeFinanzas } from '@/lib/finanzas/permisos';
import MenuMas from './menu';

export const metadata: Metadata = { title: 'Más' };

export default async function MasPage() {
  return <MenuMas finanzas={await puedeFinanzas()} />;
}
