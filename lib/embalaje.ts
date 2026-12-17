// Embalaje y control de calidad: qué se revisa en cada mesa y cómo se decide su estado.
// Sin dependencias, así se puede probar solo (lib/embalaje.test.ts).

export type ResultadoCheck = 'ok' | 'falla';
export type Checks = Record<string, ResultadoCheck>;

export type EstadoControl = 'pendiente' | 'en_revision' | 'con_falla' | 'aprobada' | 'embalada';
export type EstadoPedidoControl = 'sin_empezar' | 'en_proceso' | 'con_fallas' | 'embalado';

// Lo que se prueba en cada mesa, en el orden en que se hace en el taller.
export const PUNTOS_CONTROL = [
  { id: 'armado', nombre: 'Armado completo', ayuda: 'Todas las piezas puestas y ajustadas' },
  { id: 'estabilidad', nombre: 'Estabilidad', ayuda: 'Apoyada en el piso no cojea ni se mueve' },
  { id: 'funcionamiento', nombre: 'Funcionamiento', ayuda: 'Pegado UV firme, estructura sin juego, cajones o estantes andan' },
  { id: 'vidrio', nombre: 'Vidrio', ayuda: 'Sin rayas, astillas ni burbujas; cantos pulidos' },
  { id: 'estructura', nombre: 'Estructura y patas', ayuda: 'Sin golpes, óxido ni marcas en cromado, metal o madera' },
  { id: 'medidas_color', nombre: 'Medidas y color', ayuda: 'Coinciden con lo que compró el cliente' },
  { id: 'limpieza', nombre: 'Limpieza', ayuda: 'Sin huellas, restos de pegamento ni polvo' },
  { id: 'accesorios', nombre: 'Accesorios', ayuda: 'Regatones, tornillos y piezas sueltas incluidos' },
] as const;

// Lo que se tilda al embalar.
export const PUNTOS_EMBALAJE = [
  { id: 'protecciones', nombre: 'Esquineros y cantos protegidos' },
  { id: 'envoltorio', nombre: 'Film o burbuja en vidrio y estructura' },
  { id: 'caja', nombre: 'Cartón o caja cerrada y firme' },
  { id: 'rotulo', nombre: 'Rotulado con número de pedido y cliente' },
] as const;

export const CATEGORIAS_FALLA = [
  { id: 'vidrio', nombre: 'Vidrio' },
  { id: 'estructura', nombre: 'Estructura' },
  { id: 'estabilidad', nombre: 'Estabilidad' },
  { id: 'pegado', nombre: 'Pegado UV' },
  { id: 'terminacion', nombre: 'Terminación' },
  { id: 'medidas', nombre: 'Medidas / color' },
  { id: 'faltante', nombre: 'Falta una pieza' },
  { id: 'otro', nombre: 'Otro' },
] as const;

export const GRAVEDADES = [
  { id: 'leve', nombre: 'Leve', ayuda: 'Se arregla acá mismo' },
  { id: 'media', nombre: 'Media', ayuda: 'Hay que arreglarla antes de entregar' },
  { id: 'grave', nombre: 'Grave', ayuda: 'No se puede entregar así' },
] as const;

// Punto del control → categoría que se sugiere al reportar una falla.
const CATEGORIA_SUGERIDA: Record<string, string> = {
  armado: 'faltante',
  estabilidad: 'estabilidad',
  funcionamiento: 'pegado',
  vidrio: 'vidrio',
  estructura: 'estructura',
  medidas_color: 'medidas',
  limpieza: 'terminacion',
  accesorios: 'faltante',
};
export function categoriaSugerida(punto: string): string {
  return CATEGORIA_SUGERIDA[punto] ?? 'otro';
}

export const NOMBRE_ESTADO_CONTROL: Record<EstadoControl, string> = {
  pendiente: 'Sin revisar',
  en_revision: 'Revisando',
  con_falla: 'Con problema',
  aprobada: 'Aprobada',
  embalada: 'Embalada',
};

export const NOMBRE_ESTADO_PEDIDO: Record<EstadoPedidoControl, string> = {
  sin_empezar: 'Sin empezar',
  en_proceso: 'En proceso',
  con_fallas: 'Con problemas',
  embalado: 'Embalado',
};

// Se queda solo con puntos y resultados válidos (lo que llega del formulario no es confiable).
export function limpiarChecks(entrada: unknown): Checks {
  const salida: Checks = {};
  if (!entrada || typeof entrada !== 'object') return salida;
  for (const p of PUNTOS_CONTROL) {
    const v = (entrada as Record<string, unknown>)[p.id];
    if (v === 'ok' || v === 'falla') salida[p.id] = v;
  }
  return salida;
}

export function limpiarChecksEmbalaje(entrada: unknown): Record<string, boolean> {
  const salida: Record<string, boolean> = {};
  if (!entrada || typeof entrada !== 'object') return salida;
  for (const p of PUNTOS_EMBALAJE) if ((entrada as Record<string, unknown>)[p.id] === true) salida[p.id] = true;
  return salida;
}

export function puntosRevisados(checks: Checks): number {
  return PUNTOS_CONTROL.filter((p) => checks[p.id]).length;
}

export function todoBien(checks: Checks): boolean {
  return PUNTOS_CONTROL.every((p) => checks[p.id] === 'ok');
}

// Qué le falta a una mesa para poder aprobarla. Vacío = se puede aprobar.
export function faltaParaAprobar(checks: Checks, fallasAbiertas: number): string[] {
  const falta: string[] = [];
  const sinRevisar = PUNTOS_CONTROL.filter((p) => !checks[p.id]);
  if (sinRevisar.length) falta.push(`Falta revisar: ${sinRevisar.map((p) => p.nombre.toLowerCase()).join(', ')}`);
  const conFalla = PUNTOS_CONTROL.filter((p) => checks[p.id] === 'falla');
  if (conFalla.length) falta.push(`Marcado con falla: ${conFalla.map((p) => p.nombre.toLowerCase()).join(', ')}`);
  if (fallasAbiertas > 0) falta.push(fallasAbiertas === 1 ? 'Hay 1 falla sin resolver' : `Hay ${fallasAbiertas} fallas sin resolver`);
  return falta;
}

export function faltaParaEmbalar(estado: EstadoControl, embalaje: Record<string, boolean>, fallasAbiertas: number): string[] {
  const falta: string[] = [];
  if (estado !== 'aprobada') falta.push('Primero hay que aprobar el control de la mesa');
  if (fallasAbiertas > 0) falta.push('Hay fallas sin resolver');
  const sin = PUNTOS_EMBALAJE.filter((p) => !embalaje[p.id]);
  if (sin.length) falta.push(`Falta tildar: ${sin.map((p) => p.nombre.toLowerCase()).join(', ')}`);
  return falta;
}

// Estado de la mesa mientras se revisa (antes de aprobar).
export function estadoAlRevisar(checks: Checks, fallasAbiertas: number): EstadoControl {
  if (fallasAbiertas > 0 || Object.values(checks).includes('falla')) return 'con_falla';
  if (puntosRevisados(checks) === 0) return 'pendiente';
  return 'en_revision';
}

// Estado del pedido completo, igual que la vista embalaje_resumen.
export function estadoPedido(c: { unidades: number; aprobadas: number; embaladas: number; en_curso: number; fallas_abiertas: number }): EstadoPedidoControl {
  if (c.fallas_abiertas > 0) return 'con_fallas';
  if (c.unidades > 0 && c.embaladas >= c.unidades) return 'embalado';
  if (c.aprobadas + c.en_curso > 0) return 'en_proceso';
  return 'sin_empezar';
}

// ¿Con este control el pedido queda todo embalado y se puede pasar a la etapa "Embalada"?
// Solo se avanza desde etapas anteriores: un pedido ya coordinado o entregado no vuelve atrás.
export function pasaAEmbalada(etapa: string, c: { unidades: number; embaladas: number; fallas_abiertas: number }): boolean {
  return ['senado', 'en_fabricacion', 'lista'].includes(etapa) && c.unidades > 0 && c.embaladas >= c.unidades && c.fallas_abiertas === 0;
}

// Pedidos que aparecen en la bandeja del operario: "En fabricación" (para avisar que se terminaron),
// "Fabricada" (para embalar) y "Embalada", que siguen a mano hasta que se coordina la entrega.
export const ETAPAS_BANDEJA = ['en_fabricacion', 'lista', 'embalada'];
export function entraEnBandeja(p: { etapa: string }): boolean {
  return ETAPAS_BANDEJA.includes(p.etapa);
}

// Cómo se nombra una mesa en pantalla: "mesa ratona lucero" y "160x90 · gris · 10mm".
export function describirItem(it: {
  producto: string;
  modelo: string | null;
  medidas: string | null;
  color: string | null;
  material: string | null;
  tapa: string | null;
  puntas: string | null;
}) {
  return {
    titulo: [it.producto, it.modelo].filter(Boolean).join(' '),
    detalle: [it.medidas, it.color, it.material, it.tapa && `tapa ${it.tapa}`, it.puntas && `puntas ${it.puntas}`].filter(Boolean).join(' · '),
  };
}

// ---------------------------------------------------------------------
// Buscador de la bandeja: número, cliente, modelo, medida, color…
// Sin acentos ni mayúsculas; "160 x 90", "160X90" y "160x90" son lo mismo;
// cada palabra tiene que aparecer en algún lado ("lucero gris 160").
// ---------------------------------------------------------------------
export function normalizarBusqueda(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1x')
    .replace(/[#,;·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function coincideBusqueda(textoIndexado: string, consulta: string): boolean {
  const q = normalizarBusqueda(consulta);
  if (!q) return true;
  const base = normalizarBusqueda(textoIndexado);
  return q.split(' ').every((palabra) => {
    // Un número solo también encuentra el número de pedido exacto ("542" → #542).
    if (/^\d+$/.test(palabra)) return new RegExp(`(^|[^\\d])${palabra}`).test(base);
    return base.includes(palabra);
  });
}

// Pestañas de la bandeja.
export const VISTAS_BANDEJA = [
  { id: 'trabajar', nombre: 'Para embalar' },
  { id: 'fabricando', nombre: 'En fabricación' },
  { id: 'fallas', nombre: 'Con problemas' },
  { id: 'listos', nombre: 'Embalados' },
] as const;
export type VistaBandeja = (typeof VISTAS_BANDEJA)[number]['id'];
