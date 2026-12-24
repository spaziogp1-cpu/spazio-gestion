'use server';

import { after } from 'next/server';
import { hoyAR } from '@/lib/fechas';
import { cargarMes, type DatosMes } from '@/lib/finanzas/datos';
import { exigirFinanzas } from '@/lib/finanzas/permisos';
import { buscarRepetido, sincronizarHuber } from '@/lib/finanzas/sync';
import { validar } from '@/lib/finanzas/tipos';
import { leerMonto, plata, texto } from '@/lib/formato';
import { idPlanilla } from '@/lib/planilla/google';
import { crearAdmin } from '@/lib/supabase/admin';

// La pantalla llama a estas acciones y después vuelve a pedir el mes con traerMes. No usa revalidatePath ni
// router.refresh: a veces el refresco no se aplicaba y parecía que no se había guardado.
export type EstadoFin = { error?: string; ok?: string; repetido?: string };

export async function traerMes(mes: string): Promise<DatosMes> {
  const { supabase } = await exigirFinanzas();
  return cargarMes(supabase, mes, hoyAR());
}

const enviar = () => after(() => sincronizarHuber(crearAdmin(), true).catch((e) => console.error('huber', e)));

export async function guardarMovimiento(id: string | null, fd: FormData): Promise<EstadoFin> {
  const { miembro, supabase } = await exigirFinanzas();
  let tipo = fd.get('tipo') === 'ingreso' ? ('ingreso' as const) : ('egreso' as const);
  if (id) {
    // El tipo no se cambia: está en otra hoja de Huber.
    const { data } = await supabase.from('finanzas_movimientos').select('tipo').eq('id', id).maybeSingle();
    if (!data) return { error: 'No se encontró el movimiento.' };
    tipo = data.tipo;
  }
  const campos = Object.fromEntries(['fecha', 'categoria', 'proveedor', 'medio', 'descripcion', 'nota'].map((k) => [k, texto(fd.get(k))]));
  const v = validar(tipo, { ...campos, monto: leerMonto(fd.get('monto')) }, hoyAR());
  if ('error' in v) return { error: v.error };

  // Si este mismo formulario ya se guardó (se cortó la respuesta), no se repite.
  const idNuevo = texto(fd.get('id_nuevo'));
  if (!id) {
    if (!idNuevo || !/^[0-9a-f-]{36}$/.test(idNuevo)) return { error: 'Recargá la página y probá de nuevo.' };
    const { data: ya } = await supabase.from('finanzas_movimientos').select('id').eq('id', idNuevo).maybeSingle();
    if (ya) return { ok: 'Ya estaba guardado' };
  }

  if (!id && fd.get('confirmado') !== '1') {
    const r = await buscarRepetido(supabase, tipo, v.datos);
    if (r) return { repetido: `Ya hay uno de ${plata(r.monto)} del ${r.fecha?.split('-').reverse().join('/')}${r.descripcion ? ` (${r.descripcion})` : ''}. ¿Es otro?` };
  }

  const ruta = texto(fd.get('adjunto_ruta'));
  if (ruta && !/^[0-9a-f-]{36}-[\w.-]+$/.test(ruta)) return { error: 'El comprobante no es válido.' };
  const adjunto = ruta ? { adjunto_ruta: ruta, adjunto_nombre: texto(fd.get('adjunto_nombre')) } : {};
  const { error } = id
    ? await supabase.from('finanzas_movimientos').update({ ...v.datos, ...adjunto, pendiente: true, actualizado_por: miembro.id }).eq('id', id)
    : await supabase.from('finanzas_movimientos').insert({ id: idNuevo, tipo, ...v.datos, ...adjunto, origen: 'app', creado_por: miembro.id });
  if (error) return { error: `No se pudo guardar: ${error.message}` };
  enviar();
  return { ok: id ? 'Guardado' : `${tipo === 'ingreso' ? 'Ingreso' : 'Egreso'} de ${plata(v.datos.monto)} anotado` };
}

export async function borrarMovimiento(id: string): Promise<EstadoFin> {
  const { miembro, supabase } = await exigirFinanzas();
  const { error } = await supabase
    .from('finanzas_movimientos')
    .update({ borrado_en: new Date().toISOString(), pendiente: true, actualizado_por: miembro.id })
    .eq('id', id);
  if (error) return { error: 'No se pudo borrar.' };
  enviar();
  return { ok: 'Borrado' };
}

export async function verAdjunto(id: string): Promise<{ url?: string; error?: string }> {
  const { supabase } = await exigirFinanzas();
  const { data } = await supabase.from('finanzas_movimientos').select('adjunto_ruta').eq('id', id).maybeSingle();
  if (!data?.adjunto_ruta) return { error: 'No tiene comprobante.' };
  const { data: f } = await supabase.storage.from('finanzas').createSignedUrl(data.adjunto_ruta, 300);
  return f?.signedUrl ? { url: f.signedUrl } : { error: 'No se pudo abrir.' };
}

export async function sincronizarAhora(): Promise<EstadoFin> {
  await exigirFinanzas();
  const r = await sincronizarHuber(crearAdmin(), true);
  return r.ok ? { ok: r.traidos || r.escritos ? `Listo: ${r.traidos} de Huber, ${r.escritos} hacia Huber` : 'Todo al día' } : { error: r.error };
}

export async function conectarHuber(link: string): Promise<EstadoFin> {
  const { supabase } = await exigirFinanzas();
  const id = idPlanilla(link);
  if (!id) return { error: 'Pegá el link completo de la planilla.' };
  const { error } = await supabase.from('finanzas_config').update({ planilla_id: id, ultimo_error: null }).eq('id', 1);
  if (error) return { error: 'No se pudo guardar.' };
  return sincronizarAhora();
}
