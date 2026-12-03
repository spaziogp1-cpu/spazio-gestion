import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { geocodificar, mapsConfigurado } from './geocodificar';
import { direccionCompleta, type Entrega } from './tipos';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any, any, any>;

/** Busca la dirección de una entrega en Google y guarda la ubicación. */
export async function ubicar(
  db: Cliente,
  e: Pick<Entrega, 'id' | 'direccion' | 'localidad' | 'codigo_postal'>,
  porId: string | null,
): Promise<{ ok?: string; error?: string }> {
  if (!e.direccion) return { error: 'Primero cargá la dirección.' };
  const r = await geocodificar(direccionCompleta(e));
  if (!r.ok) {
    if (r.noEncontrada) await db.from('entregas').update({ precision: 'no_encontrada' }).eq('id', e.id);
    return { error: r.error };
  }
  const u = r.ubicacion;
  const { error } = await db
    .from('entregas')
    .update({ lat: u.lat, lng: u.lng, place_id: u.placeId, direccion_google: u.direccionGoogle, precision: u.precision, ubicacion_confirmada: false })
    .eq('id', e.id);
  if (error) return { error: 'No se pudo guardar la ubicación.' };
  await db.from('entrega_eventos').insert({
    entrega_id: e.id,
    tipo: 'ubicada',
    detalle: `Ubicada por Google (${u.precision}): ${u.direccionGoogle}`,
    ...(porId ? { por_id: porId } : { por_texto: 'Sistema' }),
  });
  return { ok: u.precision === 'exacta' ? 'Ubicada en el mapa.' : 'Ubicada, pero de forma aproximada: revisala en el mapa y confirmala.' };
}

/**
 * Ubica solas en el mapa las entregas abiertas que tienen dirección y todavía no tienen ubicación
 * (las de un pedido, o las primeras que encuentre). No reintenta las que Google no encontró.
 */
export async function ubicarPendientes(db: Cliente, opciones: { pedidoId?: string; clienteId?: string; limite?: number } = {}): Promise<number> {
  if (!mapsConfigurado()) return 0;
  let q = db
    .from('entregas')
    .select('id, direccion, localidad, codigo_postal')
    .in('estado', ['revisar', 'lista'])
    .is('lat', null)
    .is('precision', null)
    .not('direccion', 'is', null)
    .limit(opciones.limite ?? 15);
  if (opciones.pedidoId) q = q.eq('pedido_id', opciones.pedidoId);
  if (opciones.clienteId) {
    const { data: ps } = await db.from('pedidos').select('id').eq('cliente_id', opciones.clienteId).not('etapa', 'in', '(entregado,cancelado)');
    const ids = ((ps ?? []) as { id: string }[]).map((p) => p.id);
    if (!ids.length) return 0;
    q = q.in('pedido_id', ids);
  }
  const { data } = await q;
  const pendientes = ((data ?? []) as Pick<Entrega, 'id' | 'direccion' | 'localidad' | 'codigo_postal'>[]).filter((e) => e.direccion?.trim());
  const r = await Promise.all(pendientes.map((e) => ubicar(db, e, null).catch(() => ({ error: 'error' }))));
  return r.filter((x) => 'ok' in x && x.ok).length;
}
