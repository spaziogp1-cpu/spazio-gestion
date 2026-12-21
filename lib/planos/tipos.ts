// Planos de Spazio: lo que sale de leer los PDF de la carpeta PLANOS del Drive
// (scripts/planos/extraer.py) y lo que usa la app para adaptarlos a otra medida.
// Unidades: los PDF están en mm, con el eje y hacia abajo (A3 apaisado: 420 × 297).

/** Un tramo de trazo: ['m', x, y], ['l', x, y] o ['c', x1, y1, x2, y2, x3, y3]. */
export type Seg = [string, ...number[]];

export type OpTexto = {
  t: 'txt';
  g: number; // gris (0.13 oscuro, 0.36 cotas y notas)
  b: boolean; // negrita
  s: number; // tamaño en mm
  x: number;
  y: number; // línea de base
  v: string;
};

export type OpTrazo = {
  t: 'path';
  g: number; // 0.13 piezas, 0.55 cotas
  w: number; // grosor en mm
  d: number[]; // guiones ([] = continuo)
  z: boolean; // cerrado
  p: Seg[];
};

export type Op = OpTexto | OpTrazo;

/** Un plano del Drive tal como quedó en lib/planos/plantillas.json. */
export type PlanoFuente = {
  drive: string; // id del archivo en Drive
  ruta: string; // RATONAS/LUNA/120x80x40.pdf
  carpeta: string; // RATONAS/LUNA
  archivo: string;
  medidas: number[] | null; // las del nombre del archivo
  ops: Op[] | null; // null: hecho con otro programa, solo se baja tal cual
};

/** Medidas pedidas, por nombre de entrada del cotizador: L, P, H (rectangulares), D, H (redondas), L, H (espejos). */
export type Medidas = Record<string, number>;
