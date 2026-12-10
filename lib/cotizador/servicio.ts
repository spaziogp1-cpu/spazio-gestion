import 'server-only';
// =====================================================================
// Cálculo para presupuestos.
//
// Los vendedores no pueden leer costos en la base, pero el precio sale
// de los costos. Por eso el cálculo corre acá, en el servidor, con la
// clave de servicio, y a quien no tiene el permiso cotizador.costos se
// le devuelve solo el precio de venta. El navegador nunca recibe costos
// de alguien sin permiso, ni puede pedir esta información directo.
// =====================================================================
import type { SupabaseClient } from '@supabase/supabase-js';
import { crearAdmin } from '@/lib/supabase/admin';
import { cargarCatalogo } from './catalogo';
import { conPiezasAgregadas, cotizar, entradaDeCantidad, entradasVisibles } from './motor';

export { entradaDeCantidad };
import { leerReceta } from './receta';
import type { AjustePieza, AjustesPiezas, Aviso, Catalogo, LineaResultado, PiezaAgregada, Receta, ResultadoCalculo, VidrioPieza } from './tipos';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;

export type ProductoVenta = {
  id: string;
  nombre: string;
  categoria: string | null;
  foto_url: string | null;
  descripcion: string | null;
  recetaId: string;
  entradas: Receta['entradas'];
};

/** Lo que necesita la pantalla del vendedor: productos cotizables, sus entradas y las etiquetas de opciones. */
export async function catalogoVenta(): Promise<{ productos: ProductoVenta[]; etiquetas: Record<string, Record<string, string>>; muestras: Record<string, string> }> {
  const db = crearAdmin();
  const [{ data: prods }, { data: vals }] = await Promise.all([
    db
      .from('cot_productos')
      .select('id, nombre, foto_url, descripcion, orden, receta_publicada_id, cot_categorias(nombre, orden), cot_recetas!cot_productos_receta_fk(definicion)')
      .eq('activo', true)
      .not('receta_publicada_id', 'is', null)
      .order('orden')
      .order('nombre'),
    db.from('cot_atributo_valores').select('atributo, valor, etiqueta, muestra, activo').eq('activo', true).order('orden'),
  ]);
  type Fila = {
    id: string;
    nombre: string;
    foto_url: string | null;
    descripcion: string | null;
    receta_publicada_id: string;
    cot_categorias: { nombre: string; orden: number } | null;
    cot_recetas: { definicion: unknown } | null;
  };
  const productos = ((prods ?? []) as unknown as Fila[])
    .filter((p) => p.cot_recetas)
    .map((p) => ({
      id: p.id,
      nombre: p.nombre,
      categoria: p.cot_categorias?.nombre ?? null,
      orden: p.cot_categorias?.orden ?? 999,
      foto_url: p.foto_url,
      descripcion: p.descripcion,
      recetaId: p.receta_publicada_id,
      entradas: leerReceta(p.cot_recetas!.definicion).entradas,
    }))
    .sort((a, b) => a.orden - b.orden)
    .map(({ orden: _o, ...p }) => p);
  const etiquetas: Record<string, Record<string, string>> = {};
  const muestras: Record<string, string> = {};
  for (const v of (vals ?? []) as { atributo: string; valor: string; etiqueta: string; muestra: string | null }[]) {
    (etiquetas[v.atributo] ??= {})[v.valor] = v.etiqueta;
    if (v.atributo === 'color' && v.muestra) muestras[v.valor] = v.muestra;
  }
  return { productos, etiquetas, muestras };
}

export type CalculoItem = {
  productoId: string;
  productoNombre: string;
  recetaId: string;
  receta: Receta;
  margen: number;
  margenProducto: number | null;
  margenManual: number | null;
  /** Sin margen (ni del producto ni escrito): hay costo pero no precio. */
  sinMargen: boolean;
  piezas: AjustesPiezas;
  extras: PiezaAgregada[];
  valores: Record<string, number | string>;
  resultado: ResultadoCalculo;
  detalle: string;
};

/** Deja solo cambios válidos sobre piezas por m² de la receta (cantidad entera 0 a 50, medidas de 1 a 600 cm) y metros a mano de las líneas por metro lineal. */
export function limpiarPiezas(receta: Receta, piezas: unknown): AjustesPiezas {
  const out: AjustesPiezas = {};
  if (!piezas || typeof piezas !== 'object') return out;
  const m2 = new Set(receta.lineas.filter((l) => l.regla === 'm2').map((l) => l.id));
  const ml = new Set(receta.lineas.filter((l) => l.regla === 'ml').map((l) => l.id));
  for (const [id, v] of Object.entries(piezas as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const a = v as Record<string, unknown>;
    // Líneas por metro lineal (pegado UV): solo los metros a mano, de 0 a 100 m.
    if (ml.has(id)) {
      const n = Number(String(a.metros ?? '').replace(',', '.'));
      if (a.metros != null && a.metros !== '' && Number.isFinite(n) && n >= 0 && n <= 100) out[id] = { metros: Math.round(n * 100) / 100 };
      continue;
    }
    if (!m2.has(id)) continue;
    const ok: AjustePieza = {};
    const cant = Number(a.cantidad);
    if (a.cantidad != null && a.cantidad !== '' && Number.isInteger(cant) && cant >= 0 && cant <= 50) ok.cantidad = cant;
    for (const k of ['ancho', 'largo'] as const) {
      const n = Number(a[k]);
      if (a[k] != null && a[k] !== '' && Number.isFinite(n) && n >= 1 && n <= 600) ok[k] = Math.round(n * 10) / 10;
    }
    Object.assign(ok, vidrioValido(a));
    if (typeof a.forma === 'boolean') ok.forma = a.forma;
    // Vidrio eliminado en el desglose (solo piezas de la receta; los agregados se sacan de la lista).
    if (a.quitada === true && !id.startsWith('extra_')) {
      ok.quitada = true;
      ok.cantidad = 0;
    }
    if (Object.keys(ok).length) out[id] = ok;
  }
  return out;
}

/** Color (valor del catálogo, ej. "gris-oscuro") y espesor en mm de una pieza, si son válidos. */
function vidrioValido(a: Record<string, unknown>): { color?: string; espesor?: string } {
  const out: { color?: string; espesor?: string } = {};
  if (typeof a.color === 'string' && /^[a-z0-9][a-z0-9-]{0,29}$/.test(a.color)) out.color = a.color;
  if (a.espesor != null && /^\d{1,2}$/.test(String(a.espesor))) out.espesor = String(a.espesor);
  return out;
}

/** Deja solo vidrios agregados válidos: hasta 20, del vidrio de una pieza por m² de la receta. */
export function limpiarAgregadas(receta: Receta, extras: unknown): PiezaAgregada[] {
  if (!Array.isArray(extras)) return [];
  const m2 = new Set(receta.lineas.filter((l) => l.regla === 'm2').map((l) => l.id));
  const out: PiezaAgregada[] = [];
  for (const x of extras.slice(0, 20)) {
    if (!x || typeof x !== 'object') continue;
    const a = x as Record<string, unknown>;
    const id = String(a.id ?? '');
    const cantidad = Number(a.cantidad);
    const ancho = Number(String(a.ancho ?? '').replace(',', '.'));
    const largo = Number(String(a.largo ?? '').replace(',', '.'));
    if (!/^extra_\d{1,3}$/.test(id) || out.some((o) => o.id === id) || !m2.has(String(a.como))) continue;
    if (!(Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 50)) continue;
    if (!(ancho >= 1 && ancho <= 600 && largo >= 1 && largo <= 600)) continue;
    const nombre = String(a.nombre ?? '').trim().slice(0, 40) || 'Vidrio agregado';
    out.push({ id, nombre, como: String(a.como), cantidad, ancho: Math.round(ancho * 10) / 10, largo: Math.round(largo * 10) / 10, forma: a.forma === true, ...vidrioValido(a) });
  }
  return out;
}

/** Calcula un producto con su receta publicada y el margen vigente. */
export async function calcularItem(
  productoId: string,
  valores: Record<string, number | string>,
  cantidad: number,
  cache?: { catalogo?: Catalogo; db?: Db },
  /** Margen puesto a mano en el presupuesto (solo quien ve costos). Si falta, se usa el del producto. */
  margenManual?: number | null,
  /** Piezas cambiadas a mano (solo quien ve costos). */
  piezas?: AjustesPiezas | null,
  /** Vidrios agregados a mano (solo quien ve costos). */
  extras?: unknown,
): Promise<CalculoItem> {
  const db = cache?.db ?? crearAdmin();
  const [{ data: prod }, { data: margen }] = await Promise.all([
    db
      .from('cot_productos')
      .select('id, nombre, activo, receta_publicada_id, cot_recetas!cot_productos_receta_fk(definicion)')
      .eq('id', productoId)
      .maybeSingle(),
    db.from('cot_margenes').select('margen').eq('producto_id', productoId).maybeSingle(),
  ]);
  const p = prod as unknown as { id: string; nombre: string; activo: boolean; receta_publicada_id: string | null; cot_recetas: { definicion: unknown } | null } | null;
  if (!p || !p.activo) throw new Error('Ese producto no existe o no se cotiza.');
  if (!p.receta_publicada_id || !p.cot_recetas) throw new Error(`${p.nombre} no tiene una receta publicada.`);
  const margenProducto = margen ? Number(margen.margen) : null;
  const manual = margenManual != null && Number.isFinite(margenManual) ? margenManual : null;
  const margenUsado = manual ?? margenProducto;

  const recetaProducto = leerReceta(p.cot_recetas.definicion);
  const agregadas = limpiarAgregadas(recetaProducto, extras);
  const receta = conPiezasAgregadas(recetaProducto, agregadas);
  const catalogo = cache?.catalogo ?? (await cargarCatalogo(db));
  if (cache) cache.catalogo = catalogo;
  const ajustes = limpiarPiezas(receta, piezas);
  // Una pieza eliminada cuya cantidad sale de una entrada (ej. bases): esa entrada queda en 0.
  const valoresUsados = { ...valores };
  for (const [id, a] of Object.entries(ajustes)) {
    if (!a.quitada) continue;
    const k = entradaDeCantidad(receta, id);
    if (k) valoresUsados[k] = 0;
  }
  // Tiene que quedar al menos un vidrio (si el producto lleva vidrios).
  const piezasM2 = receta.lineas.filter((l) => l.regla === 'm2');
  if (piezasM2.length && piezasM2.every((l) => ajustes[l.id]?.quitada)) throw new Error('Tiene que quedar al menos un vidrio.');
  // Solo se usan los valores de entradas que existen y se piden.
  const visibles = new Set(entradasVisibles(receta, valoresUsados));
  const limpios: Record<string, number | string> = {};
  for (const k of Object.keys(receta.entradas)) if (visibles.has(k) && valoresUsados[k] != null && valoresUsados[k] !== '') limpios[k] = valoresUsados[k];
  // Sin margen se calcula igual el costo (para quien lo ve), pero no hay precio.
  // El color y el espesor de los vidrios agregados se calculan igual que los de las piezas de la receta.
  for (const x of agregadas) if (x.color || x.espesor) ajustes[x.id] = { ...ajustes[x.id], color: x.color, espesor: x.espesor };
  const resultado = cotizar({ receta, catalogo, valores: limpios, cantidad, margen: margenUsado ?? 0, piezas: ajustes });
  if (margenUsado == null) {
    resultado.ok = false;
    resultado.precioUnitario = resultado.precioUnitarioCuotas = resultado.precioTotal = resultado.precioTotalCuotas = 0;
    resultado.avisos.unshift({ nivel: 'error', mensaje: `Falta el margen de ${p.nombre}` });
  }
  return {
    productoId: p.id,
    productoNombre: p.nombre,
    recetaId: p.receta_publicada_id,
    receta,
    margen: margenUsado ?? 0,
    sinMargen: margenUsado == null,
    extras: agregadas,
    margenProducto,
    margenManual: manual,
    // Solo las piezas que de verdad quedaron distintas a la receta.
    // (las eliminadas se guardan siempre, aunque la receta también diera 0).
    piezas: Object.fromEntries(Object.entries(ajustes).filter(([id, a]) => a.quitada || resultado.lineas.some((l) => l.id === id && l.original))),
    valores: limpios,
    resultado,
    detalle: [describirItem(receta, limpios, catalogo), describirVidrios(resultado.lineas, catalogo)].filter(Boolean).join(' · '),
  };
}

/** "140 × 60 × 35 cm · Bronce · 10 mm" a partir de lo elegido. */
/** Entradas de uso interno: no van en la descripción que ve el cliente. */
const INTERNAS = new Set(['ajuste', 'uv_extra']);

export function describirItem(receta: Receta, valores: Record<string, number | string>, catalogo: Catalogo): string {
  const medidas: string[] = [];
  const opciones: string[] = [];
  const visibles = new Set(entradasVisibles(receta, valores));
  for (const [k, e] of Object.entries(receta.entradas)) {
    if (!visibles.has(k) || INTERNAS.has(k)) continue;
    const v = valores[k] ?? e.def;
    if (v == null || v === '') continue;
    if (e.tipo === 'medida' && e.min !== 0) medidas.push(`${/^di[aá]metro$/i.test(e.nombre) ? 'Ø ' : ''}${String(v).replace('.', ',')}`);
    else if (e.tipo === 'medida') {
      // Las que admiten 0 (bases, regatones, UV extra) son cantidades: con su nombre y solo si no son 0.
      if (Number(v) === 0) continue;
      const u = /^(.*?)\s*\((\w+)\)$/.exec(e.nombre.toLowerCase());
      opciones.push(u ? `${u[1]} ${String(v).replace('.', ',')} ${u[2]}` : `${e.nombre.toLowerCase()}: ${String(v).replace('.', ',')}`);
    }
    else {
      const etq = (e.atributo && catalogo.valores[e.atributo]?.[String(v)]?.etiqueta) || String(v);
      const nombre = e.nombre.toLowerCase();
      const sino = e.permitidos?.length === 2 && e.permitidos.includes('si') && e.permitidos.includes('no');
      const unidad = /^(.*?)\s*\((\w+)\)$/.exec(nombre);
      if (k === 'combinada' || (sino && v === 'no')) continue; // mesa combinada: lo dicen los colores
      if (sino) opciones.push(`con ${nombre}`);
      else if (k === 'color' && visibles.has('color_bases')) opciones.push(`tapa ${etq}`);
      else if (k === 'color_bases') opciones.push(`bases ${etq}`);
      else if (nombre === 'color') opciones.push(etq);
      else if (unidad) opciones.push(`${etq} ${unidad[2]}`); // "Espesor (mm)" → "10 mm"
      else opciones.push(`${nombre} ${etq}`);
    }
  }
  return [medidas.length ? `${medidas.join(' × ')} cm` : '', ...opciones].filter(Boolean).join(' · ');
}

/**
 * Las piezas cuyo vidrio quedó distinto a lo que dice el producto (otro color, otro espesor, con forma o
 * con puntas rectas), para la descripción que ve el cliente: "bases: azul 12 mm" · "tapa: con forma".
 */
export function describirVidrios(lineas: LineaResultado[], catalogo: Catalogo): string {
  const partes: string[] = [];
  for (const l of lineas) {
    const v = l.vidrio;
    if (!v || !l.original?.vidrio || l.cantidad === 0) continue;
    const o = l.original.vidrio;
    const vidrio: string[] = [];
    if (v.color !== o.color) vidrio.push((catalogo.valores.color?.[v.color]?.etiqueta ?? v.color).toLowerCase());
    if (v.espesor !== o.espesor) vidrio.push(`${v.espesor} mm`);
    const cambios = [vidrio.join(' '), v.forma !== o.forma ? (v.forma ? 'con forma' : 'puntas rectas') : ''].filter(Boolean);
    if (cambios.length) partes.push(`${l.nombre.toLowerCase()}: ${cambios.join(', ')}`);
  }
  // Un vidrio agregado a mano se nombra si su color o espesor no es el de ninguna pieza del producto.
  const propias = lineas.filter((l) => l.vidrio && !l.id.startsWith('extra_'));
  for (const l of lineas) {
    const v = l.vidrio;
    if (!v || !l.id.startsWith('extra_')) continue;
    const cambios: string[] = [];
    if (!propias.some((x) => x.vidrio!.color === v.color)) cambios.push((catalogo.valores.color?.[v.color]?.etiqueta ?? v.color).toLowerCase());
    if (!propias.some((x) => x.vidrio!.espesor === v.espesor)) cambios.push(`${v.espesor} mm`);
    if (cambios.length) partes.push(`${l.nombre.toLowerCase()}: ${cambios.join(' ')}`);
  }
  return partes.join(' · ');
}

/** Lo que puede ver alguien sin permiso de costos. */
export type ResultadoVenta = {
  ok: boolean;
  precioUnitario: number;
  precioUnitarioCuotas: number;
  precioTotal: number;
  precioTotalCuotas: number;
  estimado: boolean;
  /** Le falta el margen para tener precio (el resto está bien). */
  faltaMargen: boolean;
  avisos: Aviso[];
  detalle: string;
  // Solo con permiso de costos:
  costos?: {
    costoUnitario: number;
    costoTotal: number;
    margen: number;
    margenProducto: number | null;
    margenReal: number;
    lineas: {
      id: string;
      nombre: string;
      costo: number;
      estimado?: string;
      minimoAplicado?: string;
      /** Piezas por m²: se pueden cambiar a mano. */
      pieza?: {
        cantidad: number;
        ancho: number;
        largo: number;
        vidrio?: VidrioPieza;
        original?: { cantidad: number; ancho?: number; largo?: number; vidrio?: VidrioPieza };
        /** Eliminada en el desglose. */
        quitada?: boolean;
        /** Entrada del formulario que da la cantidad (al eliminar la pieza pasa a 0). */
        cantidadDe?: string;
      };
      /** Líneas por metro lineal (pegado UV): metros usados y, si se cambiaron a mano, los automáticos. */
      lineal?: { metros: number; automatico?: number };
    }[];
  };
};

export function paraVenta(c: CalculoItem, verCostos: boolean): ResultadoVenta {
  const r = c.resultado;
  const base: ResultadoVenta = {
    ok: r.ok,
    precioUnitario: r.precioUnitario,
    precioUnitarioCuotas: r.precioUnitarioCuotas,
    precioTotal: r.precioTotal,
    precioTotalCuotas: r.precioTotalCuotas,
    estimado: r.lineas.some((l) => l.estimado),
    faltaMargen: c.sinMargen,
    // Los avisos dicen qué falta o qué está estimado, sin montos.
    avisos: r.avisos.map((a) => ({ nivel: a.nivel, mensaje: a.mensaje })),
    detalle: c.detalle,
  };
  if (!verCostos) return base;
  return {
    ...base,
    costos: {
      costoUnitario: r.costoUnitario,
      costoTotal: r.costoTotal,
      margen: c.margen,
      margenProducto: c.margenProducto,
      margenReal: r.margenReal,
      lineas: r.lineas.map((l) => ({
        id: l.id,
        nombre: l.nombre,
        costo: l.costo,
        estimado: l.estimado,
        minimoAplicado: l.minimoAplicado,
        pieza:
          l.regla === 'm2' && l.ancho != null && l.largo != null
            ? {
                cantidad: l.cantidad,
                ancho: l.ancho,
                largo: l.largo,
                vidrio: l.vidrio,
                original: l.original,
                ...(l.quitada ? { quitada: true } : {}),
                ...(entradaDeCantidad(c.receta, l.id) ? { cantidadDe: entradaDeCantidad(c.receta, l.id) } : {}),
              }
            : undefined,
        lineal: l.regla === 'ml' && l.unidad === 'ml' ? { metros: Math.round(l.medidaReal * 100) / 100, ...(l.original?.metros != null ? { automatico: l.original.metros } : {}) } : undefined,
      })),
    },
  };
}

/** Reglas generales que necesita el presupuesto (redondeo, cuotas, tope, validez). */
export async function reglasPresupuesto(db?: Db) {
  const { data } = await (db ?? crearAdmin()).from('cot_ajustes').select('clave, valor');
  const a = Object.fromEntries(((data ?? []) as { clave: string; valor: number | string }[]).map((x) => [x.clave, Number(x.valor)]));
  return {
    redondeo: a.redondeo || 1,
    recargoCuotas: a.recargo_cuotas ?? 0,
    topeDescuento: a.tope_descuento ?? 0.1,
    validezDias: a.validez_dias || 7,
  };
}

export const subirA = (n: number, m: number) => (m > 0 ? Math.ceil(n / m - 1e-9) * m : Math.round(n));
