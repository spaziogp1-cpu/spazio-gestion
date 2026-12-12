import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cambiarStockVariante, leerConexion, obtenerOrden, obtenerProducto } from './api';
import { avisarEquipo } from './importar';
import { calcularAjustes, cancelacionDevolvioStock, grupoDe, vendidoPorVariante, type Ajuste } from './stock-compartido';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any, any, any>;

type Evento = 'venta' | 'cancelacion';

/**
 * Cuando entra (o se cancela) una orden con productos de stock compartido, iguala el stock de
 * todos los colores de la misma medida. Cada orden se procesa una sola vez por evento.
 */
export async function ajustarStockCompartido(db: Cliente, ordenId: number, evento: Evento): Promise<void> {
  const conexion = await leerConexion(db);
  if (!conexion) return;

  const orden = await obtenerOrden(conexion, ordenId);
  const lineas = orden.products ?? [];
  const productos = [...new Set(lineas.map((l) => Number(l.product_id)).filter((id) => grupoDe(id)))];
  if (!productos.length) return;

  if (evento === 'cancelacion') {
    // Solo se devuelve lo que esta app descontó antes.
    const { data: venta } = await db
      .from('tiendanube_stock_compartido')
      .select('estado')
      .eq('orden_id', ordenId)
      .eq('evento', 'venta')
      .maybeSingle();
    if (venta?.estado !== 'hecho') return;
  }

  // Registro primero: si ya está (aviso repetido de Tienda Nube), no se vuelve a descontar.
  const { error: yaEsta } = await db
    .from('tiendanube_stock_compartido')
    .insert({ orden_id: ordenId, numero: orden.number ?? null, evento, estado: 'procesando' });
  if (yaEsta) {
    if (yaEsta.code === '23505') return;
    throw new Error(yaEsta.message);
  }

  const hechos: (Ajuste & { producto: string })[] = [];
  try {
    for (const productoId of productos) {
      const grupo = grupoDe(productoId)!;
      const producto = await obtenerProducto(conexion, productoId);
      const vendido = vendidoPorVariante(productoId, lineas);
      if (evento === 'cancelacion' && !cancelacionDevolvioStock(producto, grupo.compartirPor, vendido)) continue;
      const ajustes = calcularAjustes(producto, grupo.compartirPor, vendido, evento === 'venta' ? 'descontar' : 'devolver');
      for (const a of ajustes) {
        await cambiarStockVariante(conexion, productoId, a.varianteId, a.despues);
        hechos.push({ ...a, producto: grupo.nombre });
      }
    }
    await db
      .from('tiendanube_stock_compartido')
      .update({ estado: 'hecho', ajustes: hechos, procesado_en: new Date().toISOString() })
      .eq('orden_id', ordenId)
      .eq('evento', evento);
  } catch (e) {
    const detalle = e instanceof Error ? e.message : String(e);
    await db
      .from('tiendanube_stock_compartido')
      .update({ estado: 'error', detalle, ajustes: hechos, procesado_en: new Date().toISOString() })
      .eq('orden_id', ordenId)
      .eq('evento', evento);
    await avisarEquipo(
      db,
      'stock_compartido',
      `Revisar stock en Tienda Nube (orden #${orden.number ?? ordenId})`,
      `No se pudo igualar el stock de los colores: ${detalle}`,
      '/ajustes',
      `tnstock:${ordenId}:${evento}`,
    ).catch(() => {});
  }
}
