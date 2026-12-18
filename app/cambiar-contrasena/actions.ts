'use server';

import { redirect } from 'next/navigation';
import { miembroActual } from '@/lib/sesion';

export type EstadoCambio = { error?: string };

// Quien entró con una contraseña provisoria crea la suya y se le saca la marca.
export async function crearMiContrasena(_prev: EstadoCambio, fd: FormData): Promise<EstadoCambio> {
  const { supabase } = await miembroActual();
  const p1 = String(fd.get('password') ?? '');
  const p2 = String(fd.get('password2') ?? '');
  if (p1.length < 8) return { error: 'La contraseña tiene que tener al menos 8 caracteres.' };
  if (p1 !== p2) return { error: 'Las dos contraseñas no coinciden.' };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { error } = await supabase.auth.updateUser({ password: p1 });
  if (error) {
    if (/same|different/i.test(error.message)) return { error: 'Tiene que ser distinta de la provisoria.' };
    return { error: `No se pudo guardar: ${error.message}` };
  }

  try {
    const { crearAdmin } = await import('@/lib/supabase/admin');
    const { error: eMeta } = await crearAdmin().auth.admin.updateUserById(user.id, { app_metadata: { cambiar_contrasena: false } });
    if (eMeta) return { error: `La contraseña quedó guardada, pero no se pudo terminar: ${eMeta.message}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  // Token nuevo, ya sin la marca, para que la app lo deje pasar.
  await supabase.auth.refreshSession();
  redirect('/');
}
