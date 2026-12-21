// Qué carpeta de PLANOS del Drive corresponde a cada producto del cotizador, y cómo se leen
// sus medidas. Los productos que no están acá no tienen planos de referencia.
import { CLAVES, type Forma } from './analizar';

type Modelo = { carpeta: string; forma: Forma; variante?: (v: Record<string, unknown>) => string };

const R = (carpeta: string): Modelo => ({ carpeta, forma: 'rect' });
const O = (carpeta: string, variante?: Modelo['variante']): Modelo => ({ carpeta, forma: 'redonda', variante });

/** Por nombre de producto del cotizador (sin "Combo … + 4 Sillas Cesca"). */
const MODELOS: Record<string, Modelo> = {
  // Altas
  'Mesa Aire Alta Rectangular': R('ALTAS/AIRE/RECTANGULAR'),
  'Mesa Aire Alta Redonda': O('ALTAS/AIRE/REDONDA'),
  'Mesa Asteroide': O('ALTAS/ASTEROIDE'),
  'Mesa Constelación': R('ALTAS/CONSTELACIÓN'),
  'Mesa DJ': R('ALTAS/DJ'),
  'Escritorio Tierra': R('ALTAS/ESCRITORIO TIERRA'),
  'Mesa Galaxia': R('ALTAS/GALAXIA'),
  'Mesa Galaxia II': R('ALTAS/GALAXIA II'),
  'Mesa Lucero Medio Punto': R('ALTAS/LUCERO/MEDIOPUNTO'),
  'Mesa Lucero Rectangular': R('ALTAS/LUCERO/RECTANGULAR'),
  'Mesa Luz': O('ALTAS/LUZ'),
  'Mesa Sol': O('ALTAS/SOL', (v) => (v.espesor === '6+6' ? '6+6' : '')),
  'Mesa Tiempo': R('ALTAS/TIEMPO'),
  'Mesa Universo': R('ALTAS/UNIVERSO'),
  // Auxiliares
  'Mesa Arcos': R('AUXILIARES/ARCOS'),
  'Mesa Auxiliar Canoa': O('AUXILIARES/AUXILIAR CANOA'),
  'Mesa Cubo': R('AUXILIARES/CUBO'),
  'Mesa Cósmico': R('AUXILIARES/CÓSMICO'),
  'Mesa Estelar': O('AUXILIARES/ESTELAR', (v) => (Number(v.estantes) === 2 ? '2 estantes' : '')),
  'Mesa Lux': O('AUXILIARES/LUX'),
  'Vinilero Lyra': R('AUXILIARES/LYRA'),
  'Mesa Nova': O('AUXILIARES/NOVA'),
  'Mesa Nube': R('AUXILIARES/NUBE'),
  'Mesa Palta': R('AUXILIARES/PALTA'),
  'Mesa Órbita': R('AUXILIARES/ÓRBITA'),
  // Espejos
  'Espejo Bote': { carpeta: 'ESPEJOS/BOTE', forma: 'espejo' },
  'Espejo Tótem': { carpeta: 'ESPEJOS/TÓTEM', forma: 'espejo' },
  // Racks y estanterías
  'Estantería Aurora': R('RACKS Y ESTANTERÍAS/AURORA'),
  'Bar Spazio': R('RACKS Y ESTANTERÍAS/BAR'),
  'Recibidor Cimbra': R('RACKS Y ESTANTERÍAS/CIMBRA'),
  'Estantería Lyra': R('RACKS Y ESTANTERÍAS/ESTANTERÍA LYRA'),
  'Estantería Halo': R('RACKS Y ESTANTERÍAS/HALO'),
  'Módulo II': R('RACKS Y ESTANTERÍAS/MÓDULO II'),
  Módulo: R('RACKS Y ESTANTERÍAS/MÓDULO'),
  'Recibidor Nexo': R('RACKS Y ESTANTERÍAS/NEXO'),
  'Rack Núcleo': R('RACKS Y ESTANTERÍAS/NÚCLEO'),
  'Estantería Prisma': R('RACKS Y ESTANTERÍAS/PRISMA'),
  'Recibidor Tori': R('RACKS Y ESTANTERÍAS/TORI'),
  // Ratonas
  'Mesa Aire Ratona Rectangular': R('RATONAS/AIRE/RECTANGULAR'),
  'Mesa Aire Ratona Redonda': O('RATONAS/AIRE/REDONDA'),
  'Mesa Atlas': R('RATONAS/ATLAS'),
  'Mesa Boreal': R('RATONAS/BOREAL'),
  'Mesa Canoa Redonda': O('RATONAS/CANOA REDONDA'),
  'Mesa Canoa': R('RATONAS/CANOA'),
  'Mesa Ceres': O('RATONAS/CERES'),
  'Mesa Constelación Ratona': R('RATONAS/CONSTELACIÓN RATONA'),
  'Mesa Eclipse': R('RATONAS/ECLIPSE'),
  'Mesa Gravedad': R('RATONAS/GRAVEDAD'),
  'Mesa Gravedad II': R('RATONAS/GRAVEDAD II'),
  'Mesa Helios con Estante': R('RATONAS/HELIOS/CON ESTANTE'),
  'Mesa Helios sin Estante': R('RATONAS/HELIOS/SIN ESTANTE'),
  'Mesa Iris': R('RATONAS/IRIS'),
  'Mesa Júpiter': O('RATONAS/JÚPITER'),
  'Mesa Luna': R('RATONAS/LUNA'),
  'Mesa Saturno': O('RATONAS/SATURNO'),
  'Mesa Tierra': R('RATONAS/TIERRA'),
  'Mesa Tierra con Estante': R('RATONAS/TIERRA/CON ESTANTE'),
  'Mesa Venus': R('RATONAS/VENUS'),
  'Mesa Vértice': R('RATONAS/VÉRTICE'),
  'Mesa Zenit': O('RATONAS/ZENIT'),
};

/** Modelos con varias mesas o alturas en un mismo plano: solo se bajan los del Drive. */
const SOLO_DRIVE: Record<string, string> = {
  'Mesa Astra Dúo': 'RATONAS/ASTRA DUO',
  'Mesa Astra Dúo Recta': 'RATONAS/ASTRA DÚO RECTA',
  'Mesa Binario': 'RATONAS/BINARIO',
};

const sinCombo = (nombre: string) => nombre.replace(/^Combo /, '').replace(/ \+ \d+ Sillas? .*$/, '').trim();

export type PedidoPlano =
  | { tipo: 'modelo'; carpeta: string; forma: Forma; medidas: number[]; variante: string }
  | { tipo: 'solo-drive'; carpeta: string }
  | { tipo: 'sin-modelo' }
  | { tipo: 'faltan-medidas'; faltan: string[] };

/** Arma el pedido de plano a partir del producto del cotizador y lo elegido (valores). */
export function pedidoPlano(producto: string, valores: Record<string, unknown>): PedidoPlano {
  const nombre = sinCombo(producto);
  if (SOLO_DRIVE[nombre]) return { tipo: 'solo-drive', carpeta: SOLO_DRIVE[nombre] };
  const m = MODELOS[nombre];
  if (!m) return { tipo: 'sin-modelo' };
  const claves = CLAVES[m.forma];
  const medidas = claves.map((k) => Number(String(valores[k] ?? '').replace(',', '.')));
  const faltan = claves.filter((_, i) => !(medidas[i] > 0));
  if (faltan.length) return { tipo: 'faltan-medidas', faltan };
  return { tipo: 'modelo', carpeta: m.carpeta, forma: m.forma, medidas, variante: m.variante?.(valores) ?? '' };
}

/** ¿El producto tiene planos (para mostrar o no el botón)? */
export const tienePlano = (producto: string) => {
  const n = sinCombo(producto);
  return n in MODELOS || n in SOLO_DRIVE;
};

/** Link al plano del producto con lo elegido (para un <a>). */
export function linkPlano(producto: string, valores: Record<string, unknown>): string {
  const q = new URLSearchParams({ producto });
  for (const [k, v] of Object.entries(valores)) if (v !== '' && v != null && typeof v !== 'object') q.set(k, String(v));
  return `/cotizador/plano?${q.toString()}`;
}
