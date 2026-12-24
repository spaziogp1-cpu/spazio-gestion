// Ingresos y egresos: categorías, medios y cuentas. Sin dependencias de servidor: se puede probar.
// Los nombres son los de los desplegables de la planilla Huber.

export type Tipo = 'ingreso' | 'egreso';
/** Una fila de movimiento, igual en la app y en la planilla. */
export type Datos = {
  fecha: string | null; // AAAA-MM-DD
  categoria: string | null;
  proveedor: string | null;
  medio: string | null;
  monto: number | null;
  descripcion: string | null;
  nota: string | null;
};
export type Movimiento = Datos & {
  id: string;
  tipo: Tipo;
  origen: 'app' | 'claude' | 'planilla';
  adjunto_ruta: string | null;
  adjunto_nombre: string | null;
  pendiente: boolean;
  creado_en: string;
};
export type FilaMensual = { mes: string; tipo: Tipo; categoria: string | null; total: number; cantidad: number };

export const CATEGORIAS_INGRESO = ['Seña', 'Saldo', 'Fletes', 'Rendimientos Ppay', 'Otros Ingresos'] as const;

const VARIABLES = ['Proveedores', 'Pago a proveedores en CC', 'Flete', 'Post Venta', 'Comisiones Vendedor', 'Comisiones Bancarias'];
const FIJOS = ['Sueldos', 'Aguinaldo', 'Servicios', 'Alianzas', 'Publicidad', 'Marketing', 'Contenido', 'Monotributo', 'Logistica', 'Otros Gastos'];
const RETIROS = ['Retiros Teo', 'Retiros Agus'];
/** Mercadería recibida en cuenta corriente: es deuda con el proveedor, no plata que salió. */
export const RECIBIDO_CC = 'Proveedores en CC';
export const PAGO_CC = 'Pago a proveedores en CC';
const APARTE = ['Retiro Ahorro', RECIBIDO_CC];
export const CATEGORIAS_EGRESO = [...VARIABLES, ...FIJOS, ...RETIROS, ...APARTE];

export const PROVEEDORES_CC = [
  'Vidpro', 'Estructuras STG', 'Alberto', 'Belen tapiceria', 'Guido', 'Telas Oñate', 'Tornero', 'Ferreteria',
  'Herrajes', 'Polimovil', 'Madera', 'Estructuras ESCOMBRO', 'brian', 'Otros',
];

// Cada hoja escribe algunas cuentas distinto ("Teo MP" y "MP TEO"): en la app se ve un solo nombre.
const MEDIOS_HOJA: Record<string, { ingreso: string | null; egreso: string | null; otros?: string[] }> = {
  'MP Luis': { ingreso: 'MP Luis', egreso: 'MP Luis' },
  Transferencia: { ingreso: 'Transferencia', egreso: 'Transferencia' },
  Efectivo: { ingreso: 'Efectivo', egreso: 'Efectivo' },
  'Mercado pago': { ingreso: 'Mercado pago', egreso: 'Mercado pago' },
  'Naranja X': { ingreso: 'Naranja X', egreso: 'Naranja x', otros: ['nranja x'] },
  'MP Teo': { ingreso: 'Teo MP', egreso: 'MP TEO' },
  Felifede: { ingreso: 'Felifede', egreso: 'Felifede' },
  '-': { ingreso: null, egreso: '-' },
};
export const medios = (tipo: Tipo) => Object.keys(MEDIOS_HOJA).filter((m) => MEDIOS_HOJA[m][tipo] != null && m !== '-');
export const categorias = (tipo: Tipo): readonly string[] => (tipo === 'ingreso' ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO);

export const clave = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const enLista = (v: string | null, lista: readonly string[]) => (v == null ? undefined : lista.find((x) => clave(x) === clave(v)));

export function medioCanonico(v: string | null): string | null {
  if (!v?.trim()) return null;
  const k = clave(v);
  for (const [nombre, h] of Object.entries(MEDIOS_HOJA)) {
    if ([nombre, h.ingreso, h.egreso, ...(h.otros ?? [])].some((x) => x != null && clave(x) === k)) return nombre;
  }
  return v.trim();
}
export const medioEnHoja = (tipo: Tipo, medio: string | null) => (medio ? (MEDIOS_HOJA[medio]?.[tipo] ?? medio) : '');
/** En el desplegable de Huber "Polimovil " tiene un espacio al final. */
export const proveedorEnHoja = (p: string | null) => (p === 'Polimovil' ? 'Polimovil ' : (p ?? ''));
export const categoriaCanonica = (tipo: Tipo, v: string | null) => (v?.trim() ? (enLista(v, categorias(tipo)) ?? v.trim()) : null);
export const proveedorCanonico = (v: string | null) => (v?.trim() ? (enLista(v, PROVEEDORES_CC) ?? v.trim()) : null);

// ---------------------------------------------------------------------
// Resumen: mismas cuentas que "EERR Financiero" de Huber
// ---------------------------------------------------------------------
export type Grupo = 'ingreso' | 'variable' | 'fijo' | 'retiro' | 'aparte';
export function grupoDe(tipo: Tipo, categoria: string | null): Grupo {
  if (tipo === 'ingreso') return 'ingreso';
  if (!categoria) return 'aparte'; // cambio de efectivo, compra de dólares…
  if (VARIABLES.includes(categoria)) return 'variable';
  if (FIJOS.includes(categoria)) return 'fijo';
  if (RETIROS.includes(categoria)) return 'retiro';
  return 'aparte';
}

export type Resumen = {
  ingresos: number;
  variables: number;
  fijos: number;
  gastos: number;
  resultado: number;
  retiros: number;
  queda: number;
  aparte: number;
};
export function resumir(filas: Pick<FilaMensual, 'tipo' | 'categoria' | 'total'>[]): Resumen {
  const s: Record<Grupo, number> = { ingreso: 0, variable: 0, fijo: 0, retiro: 0, aparte: 0 };
  for (const f of filas) s[grupoDe(f.tipo, f.categoria)] += Number(f.total);
  for (const g of Object.keys(s) as Grupo[]) s[g] = Math.round(s[g] * 100) / 100;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const gastos = r2(s.variable + s.fijo);
  return {
    ingresos: s.ingreso, variables: s.variable, fijos: s.fijo, gastos, resultado: r2(s.ingreso - gastos),
    retiros: s.retiro, queda: r2(s.ingreso - gastos - s.retiro), aparte: s.aparte,
  };
}

// ---------------------------------------------------------------------
// Validación de lo que se carga en la app o por Claude
// ---------------------------------------------------------------------
export const SIN_CATEGORIA = 'Sin categoría';
const vacio = (v: unknown) => (v == null || String(v).trim() === '' ? null : String(v).trim());

export function fechaReal(v: string | null): v is string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function validar(tipo: Tipo, e: Record<string, unknown>, hoy: string): { datos: Datos } | { error: string } {
  const fecha = vacio(e.fecha) ?? hoy;
  if (!fechaReal(fecha)) return { error: 'La fecha no es válida (AAAA-MM-DD).' };
  if (fecha > hoy) return { error: `La fecha ${fecha} todavía no llegó.` };
  if (fecha < '2020-01-01') return { error: 'La fecha es demasiado vieja: revisá el año.' };
  const monto = typeof e.monto === 'number' ? Math.round(e.monto * 100) / 100 : NaN;
  if (!Number.isFinite(monto) || monto <= 0) return { error: 'El monto tiene que ser mayor a cero.' };
  if (monto >= 1e12) return { error: 'El monto es demasiado grande.' };

  const cat = vacio(e.categoria);
  if (!cat) return { error: `Elegí la categoría. Opciones: ${categorias(tipo).join(', ')}, ${SIN_CATEGORIA}.` };
  const categoria = clave(cat) === clave(SIN_CATEGORIA) ? null : (enLista(cat, categorias(tipo)) ?? '');
  if (categoria === '') return { error: `"${cat}" no es una categoría de ${tipo}s. Opciones: ${categorias(tipo).join(', ')}, ${SIN_CATEGORIA}.` };

  const conProveedor = tipo === 'egreso' && (categoria === PAGO_CC || categoria === RECIBIDO_CC || categoria === 'Proveedores');
  const prov = conProveedor ? vacio(e.proveedor) : null;
  const proveedor = prov ? (enLista(prov, PROVEEDORES_CC) ?? '') : null;
  if (proveedor === '') return { error: `"${prov}" no está en la lista de proveedores. Opciones: ${PROVEEDORES_CC.join(', ')}.` };
  if (!proveedor && (categoria === PAGO_CC || categoria === RECIBIDO_CC)) return { error: `Elegí el proveedor. Opciones: ${PROVEEDORES_CC.join(', ')}.` };

  let medio: string | null = '-';
  if (categoria !== RECIBIDO_CC) {
    medio = medioCanonico(vacio(e.medio));
    if (!medio || !medios(tipo).includes(medio)) return { error: `Elegí la cuenta o medio. Opciones: ${medios(tipo).join(', ')}.` };
  }
  const descripcion = vacio(e.descripcion)?.slice(0, 500) ?? null;
  if (!categoria && !descripcion) return { error: 'Sin categoría hace falta una descripción (por ejemplo «cambio de efectivo»).' };
  return { datos: { fecha, categoria, proveedor, medio, monto, descripcion, nota: vacio(e.nota)?.slice(0, 500) ?? null } };
}
