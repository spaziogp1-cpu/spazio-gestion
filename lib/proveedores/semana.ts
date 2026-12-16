import type { SupabaseClient } from '@supabase/supabase-js';
import { inicioSemanaProveedor, sumarDiasCorridos } from '@/lib/fechas';
import type { PedidoProveedor } from '@/lib/tipos';

/** Una línea de la planilla semanal de un proveedor. */
export type FilaSemana = {
  ppId: string;
  pedidoId: string | null;
  fecha: string;
  cantidad: number | null;
  producto: string;
  color: string;
  cliente: string;
  numero: number | null;
  /** El precio va en la primera línea de cada pedido al proveedor (es uno por pedido). */
  precio: number | null;
  primera: boolean;
  /** Cuántas líneas tiene ese pedido al proveedor (para agrupar). */
  lineas: number;
};

type ItemSemana = {
  pedido_id: string;
  producto: string;
  modelo: string | null;
  medidas: string | null;
  material: string | null;
  color: string | null;
  cantidad: number;
};

export type Semana = {
  desde: string; // sábado
  hasta: string; // viernes
  filas: FilaSemana[];
  pedidos: number;
  unidades: number;
  total: number;
  sinPrecio: number;
};

// "4", "4 unidades" → 4
const numeroInicial = (t: string | null) => {
  const m = (t ?? '').match(/^\s*(\d+)/);
  return m ? Number(m[1]) : null;
};

const unir = (...xs: (string | null | undefined)[]) => xs.map((x) => (x ?? '').trim()).filter(Boolean).join(' ');

/**
 * Todo lo pedido a un proveedor en la semana de sábado a viernes que contiene `fecha`,
 * según la fecha de pedido registrada. Cada producto del pedido del cliente es una línea.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function leerSemana(supabase: SupabaseClient<any, any, any>, proveedorId: string, nombreProveedor: string, fecha: string): Promise<Semana> {
  const desde = inicioSemanaProveedor(fecha);
  const hasta = sumarDiasCorridos(desde, 6);

  const { data } = await supabase
    .from('proveedor_pendientes')
    .select('*')
    .eq('proveedor_id', proveedorId)
    .neq('estado', 'cancelado')
    .gte('fecha_pedido', desde)
    .lte('fecha_pedido', hasta)
    .order('fecha_pedido')
    .order('creado_en');
  const pps = (data ?? []) as (PedidoProveedor & { creado_en?: string })[];

  const ids = [...new Set(pps.map((x) => x.pedido_id).filter((x): x is string => !!x))];
  const items = new Map<string, ItemSemana[]>();
  if (ids.length) {
    const { data: its } = await supabase
      .from('pedido_items')
      .select('pedido_id, producto, modelo, medidas, material, color, cantidad')
      .in('pedido_id', ids)
      .order('orden')
      .order('creado_en');
    for (const it of (its ?? []) as ItemSemana[]) {
      const lista = items.get(it.pedido_id) ?? [];
      lista.push(it);
      items.set(it.pedido_id, lista);
    }
  }

  // A Vidpro no se le piden las sillas (no llevan vidrio).
  const esVidpro = /vidpro/i.test(nombreProveedor);

  const filas: FilaSemana[] = [];
  for (const pp of pps) {
    const cliente = pp.es_stock ? 'Stock' : (pp.cliente_nombre ?? '');
    let delPedido = pp.pedido_id ? (items.get(pp.pedido_id) ?? []) : [];
    if (esVidpro) delPedido = delPedido.filter((it) => !/silla/i.test(it.producto));

    const lineas: Omit<FilaSemana, 'precio' | 'primera' | 'lineas'>[] = delPedido.length
      ? delPedido.map((it) => ({
          ppId: pp.id,
          pedidoId: pp.pedido_id,
          fecha: pp.fecha_pedido,
          cantidad: it.cantidad,
          producto: unir(it.producto, it.modelo, it.material, it.medidas),
          color: it.color ?? '',
          cliente,
          numero: pp.pedido_numero,
        }))
      : [
          {
            ppId: pp.id,
            pedidoId: pp.pedido_id,
            fecha: pp.fecha_pedido,
            cantidad: numeroInicial(pp.cantidad),
            producto: unir(pp.detalle) || '—',
            color: '',
            cliente,
            numero: pp.pedido_numero,
          },
        ];
    lineas.forEach((l, i) =>
      filas.push({ ...l, precio: i === 0 && pp.monto != null ? Number(pp.monto) : null, primera: i === 0, lineas: lineas.length }),
    );
  }

  return {
    desde,
    hasta,
    filas,
    pedidos: pps.length,
    unidades: filas.reduce((s, f) => s + (f.cantidad ?? 0), 0),
    total: pps.reduce((s, x) => s + Number(x.monto ?? 0), 0),
    sinPrecio: pps.filter((x) => x.monto == null).length,
  };
}
