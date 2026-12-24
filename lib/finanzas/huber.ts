// Ida y vuelta con la planilla Huber. Funciones puras: qué fila es cada movimiento y qué cambió de cada lado.
import { categoriaCanonica, medioCanonico, medioEnHoja, proveedorCanonico, proveedorEnHoja, type Datos, type Tipo } from './tipos';

export const HOJAS: Record<Tipo, { hoja: string; ultima: string; encabezado: string[] }> = {
  ingreso: { hoja: 'Cobros Negocio', ultima: 'F', encabezado: ['Fecha', 'Categoría', 'Medio de cobro', 'Monto Ingreso', 'Descripción'] },
  egreso: { hoja: 'Gastos Negocio', ultima: 'G', encabezado: ['Fecha', 'Categoría', 'Proveedores en CC', 'Medio de pago', 'Egreso', 'Descripción'] },
};
type Celda = string | number | boolean | null | undefined;

const txt = (v: Celda) => (v == null || String(v).trim() === '' ? null : String(v).trim());

/** Número de serie de Google (46083) o texto "2/3/2026" → AAAA-MM-DD. */
export function leerFecha(v: Celda): string | null {
  if (typeof v === 'number') return v > 20000 && v < 80000 ? new Date(Math.floor(v - 25569) * 86_400_000).toISOString().slice(0, 10) : null;
  const m = txt(v)?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

export function leerFila(tipo: Tipo, f: Celda[]): Datos | null {
  const [fecha, categoria, ...r] = f;
  const [proveedor, medio, monto, descripcion, nota] = tipo === 'egreso' ? r : [null, ...r];
  const d: Datos = {
    fecha: leerFecha(fecha),
    categoria: categoriaCanonica(tipo, txt(categoria)),
    proveedor: proveedorCanonico(txt(proveedor)),
    medio: medioCanonico(txt(medio)),
    monto: typeof monto === 'number' ? Math.round(monto * 100) / 100 : null,
    descripcion: txt(descripcion),
    nota: txt(nota),
  };
  return Object.values(d).some((x) => x != null) ? d : null;
}

/** Los textos libres van con ' adelante: así "22/12" o "=algo" quedan como texto y no como fecha o fórmula. */
export function armarFila(tipo: Tipo, d: Datos): (string | number)[] {
  const libre = (s: string | null) => (s ? `'${s}` : '');
  const [a, m, dia] = (d.fecha ?? '').split('-').map(Number);
  const inicio = [d.fecha ? `${dia}/${m}/${a}` : '', d.categoria ?? ''];
  const fin = [medioEnHoja(tipo, d.medio), d.monto ?? '', libre(d.descripcion), libre(d.nota)];
  return tipo === 'egreso' ? [...inicio, proveedorEnHoja(d.proveedor), ...fin] : [...inicio, ...fin];
}

export const firma = (d: Datos) =>
  JSON.stringify([d.fecha, d.categoria, d.proveedor, d.medio, d.monto == null ? null : Number(d.monto).toFixed(2), d.descripcion, d.nota]);

export type EnHoja = { fila: number; datos: Datos };
export type EnApp = { id: string; datos: Datos; en_planilla: Datos | null; fila: number | null; pendiente: boolean; borrado: boolean };

export type Plan = {
  /** Filas nuevas de la planilla: se crean en la app. */
  crear: EnHoja[];
  /** Cambió en la planilla (o se encontró su fila): se actualiza la app. */
  traer: { id: string; fila: number; datos: Datos; cambio: boolean }[];
  /** La fila ya no está en la planilla: se quita de la app. */
  quitar: string[];
  /** Cambios de la app sobre filas que existen. */
  escribir: { id: string; fila: number }[];
  /** Borrados en la app: se vacía la fila. */
  vaciar: { id: string; fila: number }[];
  /** Movimientos nuevos de la app: van al final. */
  agregar: string[];
  /** Borrados en la app que no están (o ya no están) en la planilla. */
  cerrar: string[];
};

export function reconciliar(hoja: EnHoja[], app: EnApp[]): Plan {
  const plan: Plan = { crear: [], traer: [], quitar: [], escribir: [], vaciar: [], agregar: [], cerrar: [] };
  const libres = new Map(hoja.map((h) => [h.fila, h]));
  const par = new Map<string, EnHoja>();
  const tomar = (id: string, h: EnHoja) => {
    par.set(id, h);
    libres.delete(h.fila);
  };
  const conocidos = app.filter((m) => m.en_planilla);

  // 1. La misma fila con lo mismo.
  for (const m of conocidos) {
    const h = m.fila != null ? libres.get(m.fila) : undefined;
    if (h && firma(h.datos) === firma(m.en_planilla!)) tomar(m.id, h);
  }
  // 2. Lo mismo en otra fila (insertaron, borraron u ordenaron filas): la más cercana.
  const porFirma = new Map<string, EnHoja[]>();
  for (const h of libres.values()) porFirma.set(firma(h.datos), [...(porFirma.get(firma(h.datos)) ?? []), h]);
  const buscar = (d: Datos, cerca: number | null) => {
    const c = (porFirma.get(firma(d)) ?? []).filter((h) => libres.has(h.fila));
    return c.sort((a, b) => (cerca == null ? 0 : Math.abs(a.fila - cerca) - Math.abs(b.fila - cerca)) || a.fila - b.fila)[0];
  };
  for (const m of conocidos) {
    if (par.has(m.id)) continue;
    const h = buscar(m.en_planilla!, m.fila);
    if (h) tomar(m.id, h);
  }
  // 3. Un cambio de la app que llegó a escribirse aunque no quedó anotado (se cortó la conexión).
  for (const m of app) {
    if (par.has(m.id) || !m.pendiente || m.borrado) continue;
    const h = buscar(m.datos, m.fila);
    if (h) tomar(m.id, h);
  }
  // 4. La misma fila con algún dato corregido a mano en la planilla.
  for (const m of conocidos) {
    if (par.has(m.id) || m.fila == null) continue;
    const h = libres.get(m.fila);
    const v = m.en_planilla!;
    if (h && ((v.monto != null && h.datos.monto === v.monto) || (v.descripcion != null && h.datos.descripcion === v.descripcion))) tomar(m.id, h);
  }

  for (const m of app) {
    const h = par.get(m.id);
    if (!h) {
      if (m.borrado) plan.cerrar.push(m.id);
      else if (!m.en_planilla || m.pendiente) plan.agregar.push(m.id);
      else plan.quitar.push(m.id);
      continue;
    }
    if (m.borrado) plan.vaciar.push({ id: m.id, fila: h.fila });
    else if (m.pendiente && firma(m.datos) !== firma(h.datos)) plan.escribir.push({ id: m.id, fila: h.fila });
    else {
      const cambio = firma(m.datos) !== firma(h.datos);
      if (cambio || m.pendiente || m.fila !== h.fila || !m.en_planilla || firma(m.en_planilla) !== firma(h.datos))
        plan.traer.push({ id: m.id, fila: h.fila, datos: h.datos, cambio });
    }
  }
  plan.crear = [...libres.values()].sort((a, b) => a.fila - b.fila);
  return plan;
}

/** Si de golpe faltan muchas filas, algo raro pasó en la planilla: mejor frenar que borrar. */
export const demasiadosBorrados = (quitar: number, total: number) => quitar > Math.max(20, total * 0.05);
