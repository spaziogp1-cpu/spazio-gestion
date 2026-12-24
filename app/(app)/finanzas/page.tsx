import type { Metadata } from 'next';
import { hoyAR } from '@/lib/fechas';
import { cargarMes } from '@/lib/finanzas/datos';
import { conFinanzas } from '@/lib/finanzas/permisos';
import { Finanzas } from './partes';

export const metadata: Metadata = { title: 'Ingresos y egresos' };
export const maxDuration = 60;

export default async function FinanzasPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { supabase } = await conFinanzas();
  const hoy = hoyAR();
  return <Finanzas inicial={await cargarMes(supabase, (await searchParams).mes ?? '', hoy)} hoy={hoy} />;
}
