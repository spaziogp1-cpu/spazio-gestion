// Stock compartido entre colores en Tienda Nube.
// Algunas mesas usan la misma estructura en todos los colores: lo que limita cuántas se pueden
// vender es la estructura, no el vidrio. Tienda Nube descuenta solo el color vendido; acá se
// calcula cuánto hay que descontar (o devolver) a los demás colores de la misma medida.
// Sin dependencias de servidor: se puede probar.

export type GrupoStock = {
  productoId: number;
  nombre: string;
  /** Propiedad de la variante que define qué colores comparten stock (los de igual valor). */
  compartirPor: string;
};

/** Productos cuyos colores comparten stock, de a una medida por vez. */
export const GRUPOS_STOCK: GrupoStock[] = [
  { productoId: 347154672, nombre: 'Mesa Helios sin Estante', compartirPor: 'Medida' },
];

export const grupoDe = (productoId: number | string | null | undefined) =>
  GRUPOS_STOCK.find((g) => g.productoId === Number(productoId)) ?? null;

type Texto = string | Record<string, string> | null | undefined;
const texto = (t: Texto) => (typeof t === 'string' ? t : t ? (t.es ?? Object.values(t)[0] ?? '') : '').trim();

export type ProductoTN = {
  id: number;
  attributes?: Texto[];
  variants?: { id: number; stock: number | null; values?: Texto[] }[];
};

export type LineaOrden = { product_id?: number | string | null; variant_id?: number | string | null; quantity?: number | string | null };

export type Ajuste = { varianteId: number; valor: string; antes: number; despues: number };

/** Valor de la propiedad (ej. "100x70x45") de cada variante del producto. */
export function valoresPorVariante(p: ProductoTN, propiedad: string): Map<number, string> {
  const i = (p.attributes ?? []).findIndex((a) => texto(a).toLowerCase() === propiedad.toLowerCase());
  const m = new Map<number, string>();
  if (i < 0) return m;
  for (const v of p.variants ?? []) m.set(Number(v.id), texto(v.values?.[i]));
  return m;
}

/**
 * Cuánto se vendió de cada variante del producto en la orden.
 */
export function vendidoPorVariante(productoId: number, lineas: LineaOrden[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const l of lineas) {
    if (Number(l.product_id) !== productoId) continue;
    const id = Number(l.variant_id);
    const q = Math.max(0, Math.floor(Number(l.quantity ?? 1) || 0));
    if (!id || !q) continue;
    m.set(id, (m.get(id) ?? 0) + q);
  }
  return m;
}

/**
 * Venta: Tienda Nube ya descontó cada color vendido. A cada variante de la misma medida se le
 * descuenta lo vendido de los OTROS colores de esa medida (la vendida ya bajó sola).
 * Cancelación con stock devuelto: lo mismo, pero sumando.
 * Las variantes con stock infinito (null) no se tocan.
 */
export function calcularAjustes(
  p: ProductoTN,
  propiedad: string,
  vendido: Map<number, number>,
  sentido: 'descontar' | 'devolver',
): Ajuste[] {
  const valores = valoresPorVariante(p, propiedad);
  const totalPorValor = new Map<string, number>();
  for (const [id, q] of vendido) {
    const val = valores.get(id);
    if (val) totalPorValor.set(val, (totalPorValor.get(val) ?? 0) + q);
  }
  const ajustes: Ajuste[] = [];
  for (const v of p.variants ?? []) {
    if (v.stock === null || v.stock === undefined) continue;
    const val = valores.get(Number(v.id));
    if (!val) continue;
    const cambio = (totalPorValor.get(val) ?? 0) - (vendido.get(Number(v.id)) ?? 0);
    if (cambio <= 0) continue;
    const despues = sentido === 'descontar' ? Math.max(0, v.stock - cambio) : v.stock + cambio;
    if (despues !== v.stock) ajustes.push({ varianteId: Number(v.id), valor: val, antes: v.stock, despues });
  }
  return ajustes;
}

/**
 * Al cancelar, Tienda Nube puede devolver o no el stock al color vendido. Se nota porque ese
 * color queda por encima de los demás de su medida. Solo en ese caso se devuelve al resto.
 */
export function cancelacionDevolvioStock(p: ProductoTN, propiedad: string, vendido: Map<number, number>): boolean {
  const valores = valoresPorVariante(p, propiedad);
  const stock = new Map((p.variants ?? []).map((v) => [Number(v.id), v.stock]));
  for (const [id] of vendido) {
    const val = valores.get(id);
    const propio = stock.get(id);
    if (!val || propio === null || propio === undefined) continue;
    const otros = (p.variants ?? [])
      .filter((v) => Number(v.id) !== id && !vendido.has(Number(v.id)) && valores.get(Number(v.id)) === val && v.stock !== null)
      .map((v) => v.stock as number);
    if (otros.length && propio > Math.max(...otros)) return true;
  }
  return false;
}
