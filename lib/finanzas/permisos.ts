import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { miembroActual } from '@/lib/sesion';

/** ¿Quien usa la app está en finanzas_accesos? No depende del rol: un admin tampoco entra si no está. */
export const puedeFinanzas = cache(async (): Promise<boolean> => {
  const { supabase } = await miembroActual();
  const { data } = await supabase.rpc('puede_finanzas');
  return data === true;
});

export async function conFinanzas() {
  if (!(await puedeFinanzas())) redirect('/');
  return miembroActual();
}

/** Para server actions: tira un error en vez de redirigir. */
export async function exigirFinanzas() {
  if (!(await puedeFinanzas())) throw new Error('No tenés acceso a ingresos y egresos.');
  return miembroActual();
}
