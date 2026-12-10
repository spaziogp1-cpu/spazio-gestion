// Tipos del cotizador. El motor no conoce la base de datos: recibe estos
// objetos ya cargados y devuelve el resultado.

export type Unidad = 'm2' | 'ml' | 'unidad' | 'fijo' | 'kg' | 'hora';
export type TipoInsumo =
  | 'vidrio'
  | 'espejo'
  | 'madera'
  | 'estructura'
  | 'herraje'
  | 'proceso'
  | 'mano_obra'
  | 'embalaje'
  | 'flete'
  | 'otro';

export type Tarifa = {
  id?: number | string;
  variante: Record<string, string>;
  precio: number;
  referencia?: number | null;
  minimo?: number | null;
  incremento?: number | null;
  nota?: string | null;
};

export type Insumo = {
  id?: string;
  codigo: string;
  nombre: string;
  tipo: TipoInsumo;
  unidad: Unidad;
  atributos: string[];
  minimo?: number | null;
  minimo_por?: 'pieza' | 'item' | null;
  tarifas: Tarifa[];
};

/** Valores de atributos con sus grupos de precio (rosa → "color"). */
export type ValoresAtributos = Record<string, Record<string, { etiqueta?: string; grupos: string[] }>>;

export type Catalogo = {
  insumos: Record<string, Insumo>;
  valores: ValoresAtributos;
  /** Reglas generales: recargo_cuotas, redondeo, ajuste_vidpro... */
  ajustes: Record<string, number>;
};

// ---------------------------------------------------------------------
// Recetas
// ---------------------------------------------------------------------
// "mostrarSi": fórmula con las entradas anteriores; si da falso, la entrada no se pide ni se usa.
export type EntradaMedida = { tipo: 'medida'; nombre: string; min?: number; max?: number; def?: number; mostrarSi?: string };
export type EntradaOpcion = {
  tipo: 'opcion';
  nombre: string;
  atributo?: string; // de qué atributo salen los valores (color, espesor...)
  permitidos?: string[]; // si falta, todos los activos del atributo
  def?: string;
  mostrarSi?: string;
};
export type Entrada = EntradaMedida | EntradaOpcion;

export type Regla = 'm2' | 'ml' | 'unidad' | 'fijo' | 'porcentaje' | 'tabla' | 'formula';

export type Linea = {
  id: string; // corto y sin espacios: tapa, lat, uv
  nombre: string;
  regla: Regla;
  insumo?: string; // código del insumo (no hace falta en "porcentaje")
  insumoFormula?: string; // alternativa: una fórmula que devuelve el código
  variante?: Record<string, string>; // atributo → fórmula
  condicion?: string; // si es falsa, la línea no va
  cantidad?: string; // cuántas piezas (por defecto 1)
  ancho?: string; // cm, para m2
  largo?: string; // cm, para m2
  metros?: string; // metros lineales por pieza, para ml (si falta en una pieza con ancho y largo: el perímetro)
  porcentaje?: string; // para "porcentaje": 0.20 o aj.ajuste_vidpro
  sobre?: string[]; // ids de líneas anteriores sobre las que se calcula el porcentaje
  referencia?: string; // para "tabla": la medida con la que se busca o estima el precio
  monto?: string; // para "formula": el costo; puede usar "precio" (la tarifa)
  nota?: string;
};

export type Receta = {
  entradas: Record<string, Entrada>;
  /** Orden de las entradas (la base no conserva el orden de las claves de un objeto). */
  orden?: string[];
  lineas: Linea[];
  precioMinimo?: number | null;
};

// ---------------------------------------------------------------------
// Pedido de cálculo y resultado
// ---------------------------------------------------------------------
/**
 * Cambios a mano en las piezas de un producto (por id de línea m²): cantidad y medidas en cm,
 * y el vidrio de esa pieza (color, espesor en mm y si va con forma o con puntas rectas).
 */
export type AjustePieza = {
  cantidad?: number;
  ancho?: number;
  largo?: number;
  color?: string;
  espesor?: string;
  forma?: boolean;
  /** Vidrio eliminado del presupuesto ("Eliminar vidrio" en el desglose): cuenta como cantidad 0. */
  quitada?: boolean;
  /**
   * Líneas por metro lineal (ej. pegado UV): metros puestos a mano en lugar de los que calcula la receta
   * (en total para la línea, antes del mínimo por mesa). Si falta, se usa el cálculo automático.
   */
  metros?: number;
};
export type AjustesPiezas = Record<string, AjustePieza>;
/** Vidrio agregado a mano en un presupuesto: del mismo vidrio que la pieza "como" de la receta. */
export type PiezaAgregada = {
  id: string;
  nombre: string;
  como: string;
  cantidad: number;
  ancho: number;
  largo: number;
  forma?: boolean;
  /** Si es de otro color o espesor que la pieza "como". */
  color?: string;
  espesor?: string;
};

/** El vidrio de una pieza por m²: color, espesor (mm) y si lleva recargo de forma. */
export type VidrioPieza = { color: string; espesor: string; forma: boolean };

export type PedidoCalculo = {
  receta: Receta;
  catalogo: Catalogo;
  valores: Record<string, number | string>; // medidas y opciones elegidas
  cantidad?: number;
  margen: number; // 0.45 = 45% sobre el precio de venta
  /** Piezas cambiadas a mano en este presupuesto (pisan lo que calcula la receta). */
  piezas?: AjustesPiezas;
};

export type LineaResultado = {
  id: string;
  nombre: string;
  regla: Regla;
  insumo?: string;
  insumoNombre?: string;
  variante?: Record<string, string>;
  cantidad: number;
  ancho?: number;
  largo?: number;
  medida: number; // m², metros o unidades que se cobran (con mínimos)
  medidaReal: number; // sin mínimos
  unidad: Unidad | 'porcentaje';
  precioUnitario: number;
  costo: number;
  minimoAplicado?: string;
  estimado?: string; // texto interno: "estimada, confirmar con STG"
  tarifaId?: number | string;
  /** Piezas de vidrio: el color, espesor y forma con que se calculó. */
  vidrio?: VidrioPieza;
  /** Si la pieza se cambió a mano: lo que daba la receta. */
  original?: { cantidad: number; ancho?: number; largo?: number; vidrio?: VidrioPieza; metros?: number };
  /** Pieza eliminada a mano en el presupuesto (no se cobra ni se pide). */
  quitada?: boolean;
};

export type Aviso = { nivel: 'error' | 'advertencia'; linea?: string; mensaje: string };

export type ResultadoCalculo = {
  ok: boolean;
  lineas: LineaResultado[];
  costoUnitario: number;
  precioUnitario: number; // transferencia, redondeado
  precioUnitarioCuotas: number;
  cantidad: number;
  costoTotal: number;
  precioTotal: number;
  precioTotalCuotas: number;
  margen: number;
  margenReal: number; // después del redondeo
  avisos: Aviso[];
  /** Copia de todo lo que se usó, para la foto del presupuesto. */
  tarifasUsadas: { insumo: string; tarifa: Tarifa }[];
  motor: string;
};
