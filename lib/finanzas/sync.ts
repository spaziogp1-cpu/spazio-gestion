import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { extenderTabla, planillaConfigurada, sheets } from '@/lib/planilla/google';
import { armarFila, demasiadosBorrados, HOJAS, leerFila, reconciliar, type EnApp, type EnHoja } from './huber';
import { clave, type Datos, type Tipo } from './tipos';

// Lleva y trae los movimientos entre la app y la planilla Huber.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any, any, any>;
export type ResultadoSync = { ok: boolean; error?: string; ocupado?: boolean; traidos?: number; escritos?: number };

const CAMPOS = 'id, fecha, categoria, proveedor, medio, monto, descripcion, nota, en_planilla, fila, pendiente, borrado_en, actualizado_en';
type FilaDb = Datos & { id: string; en_planilla: Datos | null; fila: number | null; pendiente: boolean; borrado_en: string | null; actualizado_en: string };

const datosDe = (m: FilaDb): Datos => ({
  fecha: m.fecha, categoria: m.categoria, proveedor: m.proveedor, medio: m.medio,
  monto: m.monto == null ? null : Number(m.monto), descripcion: m.descripcion, nota: m.nota,
});
function ver<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

async function leerApp(db: Cliente, tipo: Tipo, planilla: string): Promise<FilaDb[]> {
  const todas: FilaDb[] = [];
  for (let desde = 0; ; desde += 1000) {
    const lote = ver(
      await db.from('finanzas_movimientos').select(CAMPOS).eq('tipo', tipo)
        .or(`planilla_id.eq.${planilla},planilla_id.is.null`).or('borrado_en.is.null,pendiente.is.true')
        .order('creado_en').order('id').range(desde, desde + 999),
    ) as unknown as FilaDb[];
    todas.push(...lote);
    if (lote.length < 1000) return todas;
  }
}

async function leerHoja(tipo: Tipo, planilla: string): Promise<{ filas: EnHoja[]; largo: number }> {
  const { hoja, ultima, encabezado } = HOJAS[tipo];
  const j = (await sheets(
    `/values/${encodeURIComponent(`'${hoja}'!A1:${ultima}`)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`, undefined, planilla,
  )) as { values?: (string | number | boolean)[][] };
  const v = j.values ?? [];
  if (!encabezado.every((e, i) => clave(String(v[0]?.[i] ?? '')) === clave(e)))
    throw new Error(`Cambiaron las columnas de «${hoja}» en Huber: se esperaba ${encabezado.join(' · ')}. No se tocó nada.`);
  const filas = v.slice(1).flatMap((f, i) => {
    const datos = leerFila(tipo, f);
    return datos ? [{ fila: i + 2, datos }] : [];
  });
  return { filas, largo: v.length };
}

async function sincronizarHoja(db: Cliente, tipo: Tipo, planilla: string) {
  const app = await leerApp(db, tipo, planilla);
  const { filas, largo } = await leerHoja(tipo, planilla);
  const porId = new Map(app.map((m) => [m.id, m]));
  const plan = reconciliar(
    filas,
    app.map((m): EnApp => ({ id: m.id, datos: datosDe(m), en_planilla: m.en_planilla, fila: m.fila, pendiente: m.pendiente, borrado: m.borrado_en != null })),
  );
  if (demasiadosBorrados(plan.quitar.length, app.length))
    throw new Error(`En «${HOJAS[tipo].hoja}» faltan ${plan.quitar.length} filas que antes estaban. Por las dudas no se tocó nada: revisá la planilla.`);

  // De la planilla a la app. Si alguien editó el movimiento mientras tanto, gana esa edición (queda para la próxima vuelta).
  const actualizar = async (id: string, cambios: Record<string, unknown>) =>
    ver(await db.from('finanzas_movimientos').update(cambios).eq('id', id).eq('actualizado_en', porId.get(id)!.actualizado_en));
  for (let i = 0; i < plan.crear.length; i += 500) {
    ver(
      await db.from('finanzas_movimientos').insert(
        plan.crear.slice(i, i + 500).map((h) => ({ tipo, ...h.datos, origen: 'planilla', planilla_id: planilla, fila: h.fila, en_planilla: h.datos, pendiente: false })),
      ),
    );
  }
  const enTandas = async <T>(xs: T[], f: (x: T) => Promise<unknown>) => {
    for (let i = 0; i < xs.length; i += 20) await Promise.all(xs.slice(i, i + 20).map(f));
  };
  await enTandas(plan.traer, (t) => actualizar(t.id, { ...t.datos, fila: t.fila, en_planilla: t.datos, planilla_id: planilla, pendiente: false }));
  await enTandas(plan.quitar, (id) => actualizar(id, { borrado_en: new Date().toISOString(), pendiente: false }));
  await enTandas(plan.cerrar, (id) => actualizar(id, { pendiente: false }));

  // De la app a la planilla.
  const { hoja, ultima } = HOJAS[tipo];
  const nuevas = plan.agregar.map((id, i) => ({ id, fila: largo + 1 + i }));
  const escribir = [...plan.escribir, ...nuevas];
  const ancho = armarFila(tipo, { fecha: null, categoria: null, proveedor: null, medio: null, monto: null, descripcion: null, nota: null });
  const cambios = [
    ...escribir.map((x) => ({ fila: x.fila, valores: armarFila(tipo, datosDe(porId.get(x.id)!)) })),
    ...plan.vaciar.map((x) => ({ fila: x.fila, valores: ancho })),
  ];
  if (cambios.length) {
    if (nuevas.length) await extenderTabla(hoja, largo + nuevas.length, planilla).catch((e) => console.error('huber: extender tabla', e));
    await sheets('/values:batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: cambios.map((c) => ({ range: `'${hoja}'!A${c.fila}:${ultima}${c.fila}`, values: [c.valores] })),
      }),
    }, planilla);
    await enTandas(escribir, (x) =>
      actualizar(x.id, { fila: x.fila, en_planilla: datosDe(porId.get(x.id)!), planilla_id: planilla, pendiente: false }),
    );
    await enTandas(plan.vaciar, (x) => actualizar(x.id, { pendiente: false, en_planilla: null, fila: null }));
  }
  return { traidos: plan.crear.length + plan.traer.filter((t) => t.cambio).length + plan.quitar.length, escritos: cambios.length };
}

/** Sincroniza las dos hojas. `db` tiene que ser el cliente de servicio. De a uno por vez. */
export async function sincronizarHuber(db: Cliente, esperar = false): Promise<ResultadoSync> {
  const { data: cfg, error } = await db.from('finanzas_config').select('planilla_id').eq('id', 1).maybeSingle();
  if (error) return { ok: false, error: 'Falta correr la migración 0036 en Supabase.' };
  if (!cfg?.planilla_id) return { ok: false, error: 'Falta conectar la planilla Huber.' };
  if (!planillaConfigurada()) return { ok: false, error: 'Falta GOOGLE_SERVICE_ACCOUNT_JSON en Vercel.' };

  const tomar = async () => {
    const { data } = await db.from('finanzas_config')
      .update({ bloqueado_hasta: new Date(Date.now() + 70_000).toISOString() })
      .eq('id', 1).lt('bloqueado_hasta', new Date().toISOString()).select('id');
    return Boolean(data?.length);
  };
  let mio = await tomar();
  for (let i = 0; !mio && esperar && i < 10; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    mio = await tomar();
  }
  if (!mio) return { ok: false, ocupado: true, error: 'Se está sincronizando en este momento.' };

  const fin: Record<string, unknown> = { bloqueado_hasta: '2000-01-01T00:00:00Z' };
  try {
    const a = await sincronizarHoja(db, 'ingreso', cfg.planilla_id);
    const b = await sincronizarHoja(db, 'egreso', cfg.planilla_id);
    Object.assign(fin, { ultimo_ok: new Date().toISOString(), ultimo_error: null });
    return { ok: true, traidos: a.traidos + b.traidos, escritos: a.escritos + b.escritos };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('huber', msg);
    fin.ultimo_error = msg;
    return { ok: false, error: msg };
  } finally {
    await db.from('finanzas_config').update(fin).eq('id', 1);
  }
}

/** Posibles repetidos: mismo tipo y monto, el mismo día o uno de diferencia. */
export async function buscarRepetido(db: Cliente, tipo: Tipo, d: Datos): Promise<(Datos & { id: string }) | null> {
  const dia = (n: number) => new Date(Date.parse(`${d.fecha}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const { data } = await db.from('finanzas_movimientos')
    .select('id, fecha, categoria, proveedor, medio, monto, descripcion, nota')
    .eq('tipo', tipo).eq('monto', d.monto).gte('fecha', dia(-1)).lte('fecha', dia(1)).is('borrado_en', null).limit(1).maybeSingle();
  return data as (Datos & { id: string }) | null;
}
