'use server';

import { revalidatePath } from 'next/cache';
import {
  CATEGORIAS_FALLA,
  GRAVEDADES,
  estadoAlRevisar,
  faltaParaAprobar,
  faltaParaEmbalar,
  limpiarChecks,
  limpiarChecksEmbalaje,
  pasaAEmbalada,
  type Checks,
  type EstadoControl,
} from '@/lib/embalaje';
import { hoyAR } from '@/lib/fechas';
import { miembroActual } from '@/lib/sesion';
import type { EmbalajeResumen } from '@/lib/tipos';
import { cambiarEtapa } from '../pedidos/actions';

export type Resultado = { error?: string; ok?: string; id?: string };

type Supa = Awaited<ReturnType<typeof miembroActual>>['supabase'];

function refrescar(pedidoId: string) {
  revalidatePath('/embalaje');
  revalidatePath('/embalaje/control');
  revalidatePath(`/embalaje/${pedidoId}`);
  revalidatePath(`/pedidos/${pedidoId}`);
}

async function leerControl(supabase: Supa, controlId: string) {
  const { data } = await supabase
    .from('controles_calidad')
    .select('id, pedido_id, estado, checks, checks_embalaje')
    .eq('id', controlId)
    .maybeSingle();
  return data as { id: string; pedido_id: string; estado: EstadoControl; checks: Checks; checks_embalaje: Record<string, boolean> } | null;
}

async function fallasAbiertasDe(supabase: Supa, controlId: string): Promise<number> {
  const { count } = await supabase
    .from('fallas_calidad')
    .select('id', { count: 'exact', head: true })
    .eq('control_id', controlId)
    .eq('estado', 'abierta');
  return count ?? 0;
}

// ---------------------------------------------------------------------
// Revisión de una mesa
// ---------------------------------------------------------------------
export async function guardarRevision(controlId: string, checksEntrada: unknown, observaciones: string | null): Promise<Resultado> {
  const { supabase } = await miembroActual();
  const c = await leerControl(supabase, controlId);
  if (!c) return { error: 'No se encontró la mesa.' };
  if (c.estado === 'embalada') return { error: 'Esta mesa ya está embalada. Reabrila para cambiar el control.' };
  const checks = limpiarChecks(checksEntrada);
  const abiertas = await fallasAbiertasDe(supabase, controlId);
  const { error } = await supabase
    .from('controles_calidad')
    .update({ checks, observaciones: observaciones?.trim() || null, estado: estadoAlRevisar(checks, abiertas) })
    .eq('id', controlId);
  if (error) return { error: 'No se pudo guardar la revisión.' };
  refrescar(c.pedido_id);
  return { ok: 'Guardado' };
}

export async function aprobarControl(controlId: string): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  const c = await leerControl(supabase, controlId);
  if (!c) return { error: 'No se encontró la mesa.' };
  const falta = faltaParaAprobar(limpiarChecks(c.checks), await fallasAbiertasDe(supabase, controlId));
  if (falta.length) return { error: falta.join('. ') + '.' };
  const { error } = await supabase
    .from('controles_calidad')
    .update({ estado: 'aprobada', revisado_por: miembro.id, revisado_en: new Date().toISOString() })
    .eq('id', controlId);
  if (error) return { error: 'No se pudo aprobar.' };
  refrescar(c.pedido_id);
  return { ok: 'Mesa aprobada' };
}

// Vuelve a revisión una mesa aprobada o embalada (si se golpeó, si se embaló mal…).
export async function reabrirControl(controlId: string): Promise<Resultado> {
  const { supabase } = await miembroActual();
  const c = await leerControl(supabase, controlId);
  if (!c) return { error: 'No se encontró la mesa.' };
  const abiertas = await fallasAbiertasDe(supabase, controlId);
  const { error } = await supabase
    .from('controles_calidad')
    .update({
      estado: estadoAlRevisar(limpiarChecks(c.checks), abiertas),
      checks_embalaje: {},
      bultos: null,
      embalado_por: null,
      embalado_en: null,
    })
    .eq('id', controlId);
  if (error) return { error: 'No se pudo reabrir.' };
  refrescar(c.pedido_id);
  return { ok: 'Mesa reabierta' };
}

// ---------------------------------------------------------------------
// Fallas
// ---------------------------------------------------------------------
export async function reportarFalla(
  controlId: string,
  datos: { categoria: string; gravedad: string; descripcion: string; punto?: string | null },
): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  const c = await leerControl(supabase, controlId);
  if (!c) return { error: 'No se encontró la mesa.' };
  const descripcion = datos.descripcion?.trim();
  if (!descripcion) return { error: 'Contá en pocas palabras qué falla.' };
  const categoria = CATEGORIAS_FALLA.some((x) => x.id === datos.categoria) ? datos.categoria : 'otro';
  const gravedad = GRAVEDADES.some((x) => x.id === datos.gravedad) ? datos.gravedad : 'media';

  const { data: ped } = await supabase
    .from('pedidos_resumen')
    .select('numero, cliente_nombre, responsable_id, creado_por')
    .eq('id', c.pedido_id)
    .maybeSingle();

  // Tarea para quien vendió: así administración se entera y la falla tiene dueño.
  let tareaId: string | null = null;
  if (ped) {
    const nombreCat = CATEGORIAS_FALLA.find((x) => x.id === categoria)?.nombre ?? 'Falla';
    const { data: t } = await supabase
      .from('tareas')
      .insert({
        titulo:
          categoria === 'otro'
            ? `Problema en embalaje #${ped.numero} ${ped.cliente_nombre}: ${descripcion.length > 60 ? descripcion.slice(0, 60) + '…' : descripcion}`
            : `Resolver falla (${nombreCat.toLowerCase()}) en #${ped.numero} ${ped.cliente_nombre}`,
        descripcion: `${descripcion}\nReportada en embalaje por ${miembro.nombre}. Gravedad: ${gravedad}.`,
        responsable_id: ped.responsable_id ?? ped.creado_por ?? miembro.id,
        creado_por: miembro.id,
        prioridad: gravedad === 'grave' ? 'alta' : 'media',
        vencimiento: hoyAR(),
        pedido_id: c.pedido_id,
      })
      .select('id')
      .maybeSingle();
    tareaId = (t?.id as string | undefined) ?? null;
  }

  const { data: falla, error } = await supabase
    .from('fallas_calidad')
    .insert({ pedido_id: c.pedido_id, control_id: controlId, categoria, gravedad, descripcion, reportada_por: miembro.id, tarea_id: tareaId })
    .select('id')
    .single();
  if (error || !falla) return { error: 'No se pudo registrar la falla.' };

  // La mesa queda con falla; si vino de un punto del control, ese punto queda marcado.
  const checks = limpiarChecks(c.checks);
  if (datos.punto) checks[datos.punto] = 'falla';
  await supabase
    .from('controles_calidad')
    .update({ estado: 'con_falla', checks: limpiarChecks(checks), checks_embalaje: {}, embalado_por: null, embalado_en: null })
    .eq('id', controlId);

  refrescar(c.pedido_id);
  revalidatePath('/tareas');
  return { ok: 'Falla registrada', id: falla.id as string };
}

export async function resolverFalla(fallaId: string, resolucion: string): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  const texto = resolucion?.trim();
  if (!texto) return { error: 'Contá cómo se resolvió.' };
  const { data: f } = await supabase.from('fallas_calidad').select('id, pedido_id, control_id, tarea_id, estado').eq('id', fallaId).maybeSingle();
  if (!f) return { error: 'No se encontró la falla.' };
  if (f.estado === 'resuelta') return { ok: 'Ya estaba resuelta' };

  const { error } = await supabase
    .from('fallas_calidad')
    .update({ estado: 'resuelta', resolucion: texto, resuelta_por: miembro.id, resuelta_en: new Date().toISOString() })
    .eq('id', fallaId);
  if (error) return { error: 'No se pudo marcar como resuelta.' };
  if (f.tarea_id) await supabase.from('tareas').update({ estado: 'hecha' }).eq('id', f.tarea_id);

  // Sin fallas abiertas, la mesa vuelve a revisión y los puntos que fallaron se prueban de nuevo.
  if (f.control_id) {
    const c = await leerControl(supabase, f.control_id);
    if (c && (await fallasAbiertasDe(supabase, f.control_id)) === 0 && c.estado === 'con_falla') {
      const checks = Object.fromEntries(Object.entries(limpiarChecks(c.checks)).filter(([, v]) => v === 'ok')) as Checks;
      await supabase.from('controles_calidad').update({ checks, estado: estadoAlRevisar(checks, 0) }).eq('id', c.id);
    }
  }

  refrescar(f.pedido_id as string);
  revalidatePath('/tareas');
  return { ok: 'Falla resuelta: volvé a probar la mesa' };
}

// ---------------------------------------------------------------------
// Embalaje
// ---------------------------------------------------------------------
export async function embalarControl(controlId: string, embalajeEntrada: unknown, bultos: number | null): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  const c = await leerControl(supabase, controlId);
  if (!c) return { error: 'No se encontró la mesa.' };
  const embalaje = limpiarChecksEmbalaje(embalajeEntrada);
  const falta = faltaParaEmbalar(c.estado, embalaje, await fallasAbiertasDe(supabase, controlId));
  if (falta.length) return { error: falta.join('. ') + '.' };
  const n = bultos && Number.isFinite(bultos) && bultos > 0 ? Math.min(Math.round(bultos), 99) : 1;

  const { error } = await supabase
    .from('controles_calidad')
    .update({ estado: 'embalada', checks_embalaje: embalaje, bultos: n, embalado_por: miembro.id, embalado_en: new Date().toISOString() })
    .eq('id', controlId);
  if (error) return { error: 'No se pudo confirmar el embalaje.' };

  // Si era la última mesa y no queda ninguna falla, el pedido pasa a "Embalada".
  refrescar(c.pedido_id);
  if (await cerrarPedidoSiTermino(supabase, c.pedido_id)) return { ok: 'Pedido completo: pasó a Embalada' };
  return { ok: 'Mesa embalada' };
}

// ---------------------------------------------------------------------
// Versión simple (la que usa el operario): una mesa se confirma con un toque.
// Si vio algo, lo escribe: queda como observación, o como problema si no se puede entregar así.
// ---------------------------------------------------------------------
async function cerrarPedidoSiTermino(supabase: Supa, pedidoId: string): Promise<boolean> {
  const [{ data: r }, { data: ped }] = await Promise.all([
    supabase.from('embalaje_resumen').select('*').eq('pedido_id', pedidoId).maybeSingle(),
    supabase.from('pedidos').select('etapa').eq('id', pedidoId).maybeSingle(),
  ]);
  if (r && ped && pasaAEmbalada(ped.etapa as string, r as EmbalajeResumen)) {
    const cambio = await cambiarEtapa(pedidoId, 'embalada');
    return !cambio.error;
  }
  return false;
}

// Marca la mesa revisada y embalada. Con `arreglado`, los problemas abiertos de esa mesa quedan resueltos.
export async function confirmarEmbalada(controlId: string, observaciones: string | null, arreglado = false): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  const c = await leerControl(supabase, controlId);
  if (!c) return { error: 'No se encontró la mesa.' };
  const abiertas = await fallasAbiertasDe(supabase, controlId);
  if (abiertas > 0 && !arreglado) return { error: 'Esta mesa tiene un problema sin resolver.' };
  const ahora = new Date().toISOString();
  if (abiertas > 0) {
    await supabase
      .from('fallas_calidad')
      .update({ estado: 'resuelta', resolucion: observaciones?.trim() || 'Arreglado en embalaje', resuelta_por: miembro.id, resuelta_en: ahora })
      .eq('control_id', controlId)
      .eq('estado', 'abierta');
    const { data: ts } = await supabase.from('fallas_calidad').select('tarea_id').eq('control_id', controlId).not('tarea_id', 'is', null);
    const ids = (ts ?? []).map((t) => t.tarea_id as string);
    if (ids.length) await supabase.from('tareas').update({ estado: 'hecha' }).in('id', ids).neq('estado', 'hecha');
  }
  const { error } = await supabase
    .from('controles_calidad')
    .update({
      estado: 'embalada',
      observaciones: observaciones?.trim() || null,
      bultos: 1,
      revisado_por: miembro.id,
      revisado_en: ahora,
      embalado_por: miembro.id,
      embalado_en: ahora,
    })
    .eq('id', controlId);
  if (error) return { error: 'No se pudo guardar.' };
  refrescar(c.pedido_id);
  if (await cerrarPedidoSiTermino(supabase, c.pedido_id)) return { ok: 'Pedido completo: pasó a Embalada' };
  return { ok: 'Mesa embalada' };
}

// Todas las mesas sin problemas del pedido, embaladas de una vez.
export async function embalarTodo(pedidoId: string): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  const [{ data: controles }, { data: fallas }] = await Promise.all([
    supabase.from('controles_calidad').select('id, estado').eq('pedido_id', pedidoId),
    supabase.from('fallas_calidad').select('control_id').eq('pedido_id', pedidoId).eq('estado', 'abierta'),
  ]);
  const conProblema = new Set((fallas ?? []).map((f) => f.control_id as string));
  const ids = (controles ?? []).filter((c) => c.estado !== 'embalada' && !conProblema.has(c.id as string)).map((c) => c.id as string);
  if (ids.length === 0) return { error: 'No hay mesas para embalar.' };
  const ahora = new Date().toISOString();
  const { error } = await supabase
    .from('controles_calidad')
    .update({ estado: 'embalada', bultos: 1, revisado_por: miembro.id, revisado_en: ahora, embalado_por: miembro.id, embalado_en: ahora })
    .in('id', ids);
  if (error) return { error: 'No se pudo guardar.' };
  refrescar(pedidoId);
  if (await cerrarPedidoSiTermino(supabase, pedidoId)) return { ok: 'Pedido completo: pasó a Embalada' };
  return { ok: conProblema.size ? 'Embaladas. Quedan mesas con problemas.' : 'Embaladas' };
}

// Quien está en el taller ve que se terminó: el pedido pasa de "En fabricación" a "Fabricada".
export async function marcarFabricado(pedidoId: string): Promise<Resultado> {
  const { supabase } = await miembroActual();
  const { data: ped } = await supabase.from('pedidos').select('etapa').eq('id', pedidoId).maybeSingle();
  if (!ped) return { error: 'No se encontró el pedido.' };
  if (ped.etapa !== 'en_fabricacion' && ped.etapa !== 'senado') return { ok: 'Ya estaba fabricado' };
  const r = await cambiarEtapa(pedidoId, 'lista');
  if (r.error) return { error: r.error };
  refrescar(pedidoId);
  return { ok: 'Listo: pasó a Fabricada. Ahora revisá y embalá las mesas.' };
}

// ---------------------------------------------------------------------
// Fotos (van a la tabla de archivos del pedido, marcadas con la mesa o la falla)
// ---------------------------------------------------------------------
export async function registrarFoto(
  pedidoId: string,
  datos: { nombre: string; ruta: string; tipo_mime: string | null; tamano: number; control_id?: string | null; falla_id?: string | null },
): Promise<Resultado> {
  const { miembro, supabase } = await miembroActual();
  if (!datos.ruta.startsWith(`pedidos/${pedidoId}/`)) return { error: 'Ruta inválida.' };
  const { error } = await supabase.from('archivos').insert({
    pedido_id: pedidoId,
    nombre: datos.nombre,
    ruta: datos.ruta,
    tipo_mime: datos.tipo_mime,
    tamano: datos.tamano,
    control_id: datos.control_id ?? null,
    falla_id: datos.falla_id ?? null,
    subido_por: miembro.id,
  });
  if (error) return { error: 'No se pudo guardar la foto.' };
  refrescar(pedidoId);
  return { ok: 'Foto guardada' };
}
