import 'server-only';
import type { miembroActual } from '@/lib/sesion';
import { emailServicio } from '@/lib/planilla/google';
import { fechaReal, type FilaMensual, type Movimiento } from './tipos';

type Supa = Awaited<ReturnType<typeof miembroActual>>['supabase'];

export type DatosMes = {
  mes: string;
  movs: Movimiento[];
  anual: FilaMensual[];
  sinFecha: number;
  ventas: { cantidad: number; total: number };
  huber: { conectada: boolean; ultimoOk: string | null; ultimoError: string | null; email: string | null };
  error: string | null;
};

/** Todo lo que muestra la sección para un mes (AAAA-MM). */
export async function cargarMes(supabase: Supa, pedido: string, hoy: string): Promise<DatosMes> {
  const mes = fechaReal(`${pedido}-01`) ? pedido : hoy.slice(0, 7);
  const desde = `${mes}-01`;
  const hasta = `${new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1)).toISOString().slice(0, 7)}-01`;
  const [movR, menR, sinR, venR, cfgR] = await Promise.all([
    supabase.from('finanzas_movimientos')
      .select('id, tipo, fecha, categoria, proveedor, medio, monto, descripcion, nota, origen, adjunto_ruta, adjunto_nombre, pendiente, creado_en')
      .is('borrado_en', null).gte('fecha', desde).lt('fecha', hasta)
      .order('fecha', { ascending: false }).order('creado_en', { ascending: false }).order('fila', { ascending: false }).limit(1000),
    supabase.from('finanzas_mensual').select('*').gte('mes', `${mes.slice(0, 4)}-01`).lte('mes', `${mes.slice(0, 4)}-12`),
    supabase.from('finanzas_movimientos').select('id', { count: 'exact', head: true }).is('borrado_en', null).is('fecha', null),
    supabase.from('pedidos').select('total').neq('etapa', 'cancelado').gte('fecha_venta', desde).lt('fecha_venta', hasta),
    supabase.from('finanzas_config').select('planilla_id, ultimo_ok, ultimo_error').eq('id', 1).maybeSingle(),
  ]);
  const ventas = (venR.data ?? []) as { total: number }[];
  const falla = movR.error ?? menR.error ?? venR.error ?? cfgR.error;
  return {
    mes,
    movs: (movR.data ?? []) as Movimiento[],
    anual: (menR.data ?? []) as FilaMensual[],
    sinFecha: sinR.count ?? 0,
    ventas: { cantidad: ventas.length, total: ventas.reduce((s, v) => s + Number(v.total), 0) },
    huber: {
      conectada: Boolean(cfgR.data?.planilla_id), ultimoOk: cfgR.data?.ultimo_ok ?? null,
      ultimoError: cfgR.data?.ultimo_error ?? null, email: emailServicio(),
    },
    error: falla ? 'No se pudieron leer todos los datos. Probá de nuevo en un rato.' : null,
  };
}
