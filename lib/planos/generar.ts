// Plano de un modelo a cualquier medida: si ya está en el Drive, ese; si no, uno adaptado
// a partir de los planos del mismo modelo. No usa la base ni la red: se puede probar.
import { CLAVES, analizar, type Analisis, type Forma } from './analizar';
import { adaptar, firma } from './ajustar';
import { componer, pdfDeOps, textoMedidas } from './dibujar';
import type { PlanoFuente } from './tipos';

export type ResultadoPlano =
  | { tipo: 'drive'; fuente: PlanoFuente }
  | { tipo: 'generado'; pdf: Uint8Array; nombre: string; referencias: PlanoFuente[]; metodo: 'regla' | 'proporcion' }
  | { tipo: 'sin-plano'; motivo: string };

const cacheAnalisis = new Map<PlanoFuente, Analisis | null>();
const analizado = (f: PlanoFuente) => {
  if (!cacheAnalisis.has(f)) cacheAnalisis.set(f, analizar(f));
  return cacheAnalisis.get(f)!;
};

const igual = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 0.05);

/** Los planos de una carpeta (sin las subcarpetas) y su variante. */
export function planosDe(todos: PlanoFuente[], carpeta: string): PlanoFuente[] {
  return todos.filter((p) => p.carpeta === carpeta);
}

/**
 * @param medidas en el orden de CLAVES[forma] (L, P, H / D, H / L, H)
 * @param variante '' o la del nombre del archivo ("2 estantes", "6+6"…)
 */
export async function planoPara(todos: PlanoFuente[], carpeta: string, medidas: number[], variante = '', excluir?: PlanoFuente): Promise<ResultadoPlano> {
  const fuentes = planosDe(todos, carpeta).filter((p) => p !== excluir);
  if (!fuentes.length) return { tipo: 'sin-plano', motivo: 'No hay planos de este modelo en el Drive.' };
  const conVariante = (f: PlanoFuente) => (analizado(f)?.variante ?? varianteNombre(f.archivo)) === variante;

  // 1. ¿Ya existe?
  const exacto = fuentes.find((f) => f.medidas && igual(f.medidas, medidas) && conVariante(f));
  if (exacto) return { tipo: 'drive', fuente: exacto };

  // 2. Adaptar: los planos de la misma variante (o los comunes si no hay), agrupados por estructura.
  let base = fuentes.map(analizado).filter((a): a is Analisis => !!a && a.variante === variante && a.medidas.length === medidas.length);
  if (!base.length) base = fuentes.map(analizado).filter((a): a is Analisis => !!a && a.variante === '' && a.medidas.length === medidas.length);
  if (!base.length) return { tipo: 'sin-plano', motivo: 'Este modelo solo tiene planos especiales; no se puede adaptar a otra medida.' };
  const grupos = new Map<string, Analisis[]>();
  for (const a of base) {
    const k = firma(a);
    grupos.set(k, [...(grupos.get(k) ?? []), a]);
  }
  const dist = (a: Analisis) => a.medidas.reduce((s, x, j) => s + Math.abs(x - medidas[j]) / (x || 1), 0);
  const cercano = [...base].sort((a, b) => dist(a) - dist(b))[0];
  const grupo = grupos.get(firma(cercano))!;
  const ad = adaptar(grupo, medidas);
  const ref = ad.referencias[0];
  const pie =
    ad.metodo === 'regla'
      ? `Plano adaptado a esta medida con las reglas de los planos de ${ad.referencias.map((r) => r.fuente.archivo.replace(/\.pdf$/, '')).join(', ')}. Verificar antes de cortar.`
      : `Plano adaptado en proporción al plano de ${ref.fuente.archivo.replace(/\.pdf$/, '')}. Verificar antes de cortar.`;
  const ops = componer(ad.plano, ref, { pie });
  const titulo = `${ref.cabecera[0]?.v ?? 'Plano'} ${textoMedidas(ad.plano, medidas)}`;
  const pdf = await pdfDeOps(ops, titulo);
  return { tipo: 'generado', pdf, nombre: `${nombreArchivo(titulo)}.pdf`, referencias: ad.referencias.map((r) => r.fuente), metodo: ad.metodo };
}

function varianteNombre(archivo: string) {
  const m = archivo.match(/\(([^)]*)\)/);
  return m ? m[1].trim().toLowerCase() : '';
}

/** "Plano MESA LUNA 130 x 70 x 40 cm" → "Plano Mesa Luna 130x70x40". */
export function nombreArchivo(titulo: string) {
  const t = titulo
    .replace(/ cm$/, '')
    .replace(/ x /g, 'x')
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
    .replace(/[\\/:*?"<>|#%]+/g, ' ')
    .trim();
  return `Plano ${t}`;
}

export { CLAVES };
export type { Forma };
