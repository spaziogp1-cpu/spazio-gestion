'use server';

import { revalidatePath } from 'next/cache';
import { leerMonto, texto } from '@/lib/formato';
import { miembroActual } from '@/lib/sesion';
import { UBICACIONES_STOCK } from '@/lib/constantes';

export type EstadoStock = { error?: string; ok?: string };

function refrescar() {
  revalidatePath('/stock');
  revalidatePath('/pedidos/nuevo');
}

function leerDatos(fd: FormData) {
  const ubicacion = texto(fd.get('ubicacion')) ?? 'showroom';
  const precio = texto(fd.get('precio'));
  return {
    producto: texto(fd.get('producto')),
    modelo: texto(fd.get('modelo')),
    color: texto(fd.get('color')),
    puntas: texto(fd.get('puntas')),
    tapa: texto(fd.get('tapa')),
    material: texto(fd.get('material')),
    medidas: texto(fd.get('medidas')),
    precio: precio ? leerMonto(precio) : null,
    ubicacion: UBICACIONES_STOCK.some((u) => u.id === ubicacion) ? ubicacion : 'otro',
    notas: texto(fd.get('notas')),
    descuento_automatico: fd.get('descuento_automatico') === 'on',
  };
}

// Alta de un mueble en stock (o edición si viene el id).
export async function guardarMueble(id: string | null, _prev: EstadoStock, fd: FormData): Promise<EstadoStock> {
  const { miembro, supabase } = await miembroActual();
  const datos = leerDatos(fd);
  if (!datos.producto) return { error: 'Escribí qué producto es (mesa ratona, mesa alta…).' };

  // La foto se sube desde el celular directo al almacenamiento; acá llega solo la ruta.
  const fotoNueva = texto(fd.get('foto_ruta'));
  const quitarFoto = fd.get('quitar_foto') === '1';

  if (id) {
    const { data: antes } = await supabase.from('stock').select('foto_ruta').eq('id', id).maybeSingle();
    if (!antes) return { error: 'Ese mueble ya no está en la lista.' };
    const cambios: Record<string, unknown> = { ...datos };
    if (fotoNueva) cambios.foto_ruta = fotoNueva;
    else if (quitarFoto) cambios.foto_ruta = null;
    let { error } = await supabase.from('stock').update(cambios).eq('id', id);
    // Hasta que se corra la migración 0032, la columna no existe: se guarda sin ella.
    if (error && /descuento_automatico/.test(error.message)) {
      delete cambios.descuento_automatico;
      ({ error } = await supabase.from('stock').update(cambios).eq('id', id));
    }
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    if (antes.foto_ruta && (fotoNueva || quitarFoto)) await supabase.storage.from('archivos').remove([antes.foto_ruta]);
    refrescar();
    return { ok: 'Cambios guardados' };
  }

  const cantidad = Math.max(1, Math.round(Number(fd.get('cantidad')) || 1));
  const alta = (fila: Record<string, unknown>) => supabase.from('stock').insert(fila).select('id').single();
  let { data: nuevo, error } = await alta({ ...datos, cantidad, foto_ruta: fotoNueva, creado_por: miembro.id });
  if (error && /descuento_automatico/.test(error.message)) {
    const { descuento_automatico: _d, ...resto } = datos;
    ({ data: nuevo, error } = await alta({ ...resto, cantidad, foto_ruta: fotoNueva, creado_por: miembro.id }));
  }
  if (error || !nuevo) return { error: `No se pudo guardar: ${error?.message ?? 'error desconocido'}` };
  await supabase.from('stock_movimientos').insert({ stock_id: nuevo.id, cambio: cantidad, motivo: 'alta', creado_por: miembro.id });
  refrescar();
  return { ok: 'Cargado en stock' };
}

// Suma o resta unidades a mano (llegó otra igual, se rompió una, se contó mal…).
export async function ajustarCantidad(id: string, cambio: number): Promise<EstadoStock> {
  const { supabase } = await miembroActual();
  const n = Math.round(cambio);
  if (!n) return {};
  const { error } = await supabase.rpc('stock_mover', { p_stock: id, p_cambio: n, p_motivo: 'ajuste', p_pedido: null, p_nota: null });
  if (error) return { error: error.message };
  refrescar();
  return { ok: 'Cantidad actualizada' };
}

export async function borrarMueble(id: string): Promise<EstadoStock> {
  const { miembro, supabase } = await miembroActual();
  if (miembro.rol !== 'admin') return { error: 'Solo un admin puede borrar muebles del stock. Si se vendió, usá «Vender» o bajá la cantidad a 0.' };
  const { data: antes } = await supabase.from('stock').select('foto_ruta').eq('id', id).maybeSingle();
  const { error } = await supabase.from('stock').delete().eq('id', id);
  if (error) return { error: `No se pudo borrar: ${error.message}` };
  if (antes?.foto_ruta) await supabase.storage.from('archivos').remove([antes.foto_ruta]);
  refrescar();
  return { ok: 'Borrado' };
}
