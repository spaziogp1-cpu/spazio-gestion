// Lee un plano del Drive (ya pasado a operaciones de dibujo) y lo separa en partes con sentido:
// encabezado, vistas (planta, frente, costado…) en cm, cotas, piezas del despiece y notas.
// Así se puede adaptar a otra medida y volver a dibujar con el mismo estilo.
import type { Op, OpTexto, OpTrazo, PlanoFuente, Seg } from './tipos';

export type Forma = 'rect' | 'redonda' | 'espejo';
export type Clave = 'L' | 'P' | 'H' | 'D';

export const CLAVES: Record<Forma, Clave[]> = { rect: ['L', 'P', 'H'], redonda: ['D', 'H'], espejo: ['L', 'H'] };

/** Dónde está una coordenada de un trazo: elemento de la vista, tramo y posición dentro del tramo. */
export type Ref = { e: number; s: number; k: number };

/** Una cota: el texto con la medida, la línea y las dos marcas entre las que mide. */
export type Cota = { texto: number; linea: number; eje: 'x' | 'y'; a: Ref; b: Ref; lado: 'antes' | 'despues' };

export type Elem = { t: 'path'; op: OpTrazo } | { t: 'txt'; op: OpTexto };

export type Vista = {
  nombre: string;
  /** Título de la vista y lo que lo acompaña, en mm respecto del origen de la vista. */
  etiquetas: OpTexto[];
  /** Trazos y textos en cm respecto del origen (esquina de las piezas dibujadas). */
  elems: Elem[];
  cotas: Cota[];
  /** Qué medida corre en cada eje (sale de las cotas generales o del tipo de vista). */
  ejes: { x?: Clave; y?: Clave };
  /** Origen en el plano de referencia (mm). */
  origen: { x: number; y: number };
};

export type Pieza = {
  ancho: number; // cm, como dice la etiqueta (primer número)
  alto: number; // cm (segundo número; en las redondas, igual al ancho)
  redonda: boolean;
  /** El dibujo está girado respecto de la etiqueta (el primer número corre en vertical). */
  girada: boolean;
  /** Trazos en cm respecto de la esquina superior izquierda de la pieza. */
  trazos: OpTrazo[];
  cant: string; // "x4"
  desc: string | null;
};

export type Analisis = {
  fuente: PlanoFuente;
  forma: Forma;
  medidas: number[]; // en el orden de CLAVES[forma]
  variante: string; // '' o lo que dice el nombre entre paréntesis
  cabecera: OpTexto[]; // título, medidas y subtítulo (mm)
  escalaVistas: number; // mm por cm
  escalaDespiece: number;
  vistas: Vista[];
  despiece: { etiquetas: OpTexto[]; x: number; y: number } | null; // etiquetas en mm respecto de (x, y)
  piezas: Pieza[];
  notas: OpTexto[]; // en mm, en orden
};

const GRIS_PIEZA = 0.13;
const GRIS_COTA = 0.55;
const R_NUM = /^\d+(?:,\d+)?$/;
const ESCALAS = [2.5, 5, 7.5, 10, 12.5, 15, 20, 25, 30, 40, 50];

export const num = (s: string) => Number(s.replace(',', '.'));
export const esTexto = (o: Op): o is OpTexto => o.t === 'txt';

/** Puntos de un trazo (x, y) en orden. */
export function puntos(op: OpTrazo): [number, number][] {
  const out: [number, number][] = [];
  for (const s of op.p) for (let i = 1; i + 1 < s.length; i += 2) out.push([s[i] as number, s[i + 1] as number]);
  return out;
}

export function cajaTrazo(op: OpTrazo) {
  const ps = puntos(op);
  const xs = ps.map((p) => p[0]);
  const ys = ps.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Escala del subtítulo ("escala 1:7,5", "vistas 1:5, despiece 1:10") en mm por cm. */
function escalasDe(textos: string[]): { vistas?: number; despiece?: number } {
  const t = textos.join(' · ');
  const leer = (re: RegExp) => {
    const m = t.match(re);
    return m ? 10 / num(m[1]) : undefined;
  };
  const general = leer(/escala 1:([\d,]+)/);
  return { vistas: leer(/vistas 1:([\d,]+)/) ?? general, despiece: leer(/despiece 1:([\d,]+)/) ?? general };
}

export function formaDe(fuente: PlanoFuente): Forma {
  if (fuente.carpeta.startsWith('ESPEJOS')) return 'espejo';
  const titulo = (fuente.ops ?? []).filter(esTexto).filter((o) => o.y < 25);
  return titulo.some((o) => o.v.includes('Ø')) ? 'redonda' : 'rect';
}

export function varianteDe(archivo: string): string {
  const m = archivo.match(/\(([^)]*)\)/);
  if (m) return m[1].trim().toLowerCase();
  if (/base cruz/i.test(archivo)) return 'base cruz';
  if (/ y |-\d/.test(archivo)) return 'compuesto';
  return '';
}

/** ¿El texto es el título de una vista? (PLANTA, FRENTE, COSTADO, DESPIECE, MESA 1: PLANTA…) */
const esTituloVista = (o: OpTexto) => o.b && Math.abs(o.s - 3) < 0.01 && o.y > 35 && o.y < 285 && /^[A-ZÁÉÍÓÚÑ0-9 :]+$/.test(o.v);

export function analizar(fuente: PlanoFuente): Analisis | null {
  const ops = fuente.ops;
  if (!ops || !fuente.medidas) return null;
  const forma = formaDe(fuente);
  const n = CLAVES[forma].length;
  if (fuente.medidas.length !== n) return null;

  const cabecera = ops.filter((o): o is OpTexto => esTexto(o) && o.y <= 28);
  const titulos = ops.filter((o): o is OpTexto => esTexto(o) && esTituloVista(o));
  // Lo que acompaña a un título en la misma línea (p. ej. "vidrio 10 mm · escala 1:5" junto a DESPIECE).
  const acompana = new Map<OpTexto, OpTexto[]>();
  const usados = new Set<Op>([...cabecera, ...titulos]);
  for (const t of titulos) {
    const extra = ops.filter((o): o is OpTexto => esTexto(o) && !usados.has(o) && Math.abs(o.y - t.y) < 0.6 && o.x > t.x && o.x < t.x + 60);
    extra.forEach((e) => usados.add(e));
    acompana.set(t, extra);
  }
  const esc = escalasDe([...cabecera, ...[...acompana.values()].flat()].map((o) => o.v));
  const despT = titulos.find((t) => t.v === 'DESPIECE') ?? null;

  // Reparto de cada operación en una vista o en el despiece.
  type Caja = { x0: number; y0: number; x1: number; y1: number };
  const caja = (o: Op): Caja =>
    o.t === 'path' ? cajaTrazo(o) : { x0: o.x, y0: o.y - o.s * 0.75, x1: o.x + o.v.length * o.s * 0.5, y1: o.y };
  const vistasT = titulos.filter((t) => t !== despT);
  const enDespiece: Op[] = [];
  const porVista = new Map<OpTexto, Op[]>(vistasT.map((t) => [t, []]));
  const pie: Op[] = [];
  for (const o of ops) {
    if (usados.has(o)) continue;
    if (o.t === 'path' && o.p.length === 2 && o.p.every((s) => s[2] === 31.5)) continue; // raya del encabezado
    if (esTexto(o) && o.y >= 284) {
      pie.push(o);
      continue;
    }
    const c = caja(o);
    if (despT && c.x0 >= despT.x - 3 && c.y0 >= despT.y - 3) {
      enDespiece.push(o);
      continue;
    }
    const cand = vistasT.filter((t) => t.y <= c.y0 + 4 && t.x <= c.x0 + 20);
    const v = cand.sort((a, b) => b.y - a.y || b.x - a.x)[0] ?? vistasT.sort((a, b) => Math.hypot(a.x - c.x0, a.y - c.y0) - Math.hypot(b.x - c.x0, b.y - c.y0))[0];
    if (v) porVista.get(v)!.push(o);
    else if (esTexto(o)) enDespiece.push(o);
  }

  // Escala de las vistas: la del subtítulo, o la que dan las cotas.
  const vistas: Vista[] = [];
  let escalaVistas = esc.vistas ?? 0;
  const crudas = vistasT.map((t) => ({ t, ops: porVista.get(t)! })).filter((v) => v.ops.some((o) => o.t === 'path'));
  if (!escalaVistas) {
    const rs: number[] = [];
    for (const v of crudas) for (const c of cotasMm(v.ops)) rs.push(c.largo / c.valor);
    escalaVistas = redondearEscala(mediana(rs) || 1);
  }
  for (const { t, ops: vo } of crudas) {
    const oscuros = vo.filter((o): o is OpTrazo => o.t === 'path' && o.g === GRIS_PIEZA);
    const base = (oscuros.length ? oscuros : vo.filter((o): o is OpTrazo => o.t === 'path')).map(cajaTrazo);
    const ox = Math.min(...base.map((b) => b.x0));
    const oy = Math.min(...base.map((b) => b.y0));
    const s = escalaVistas;
    const elems: Elem[] = vo.map((o) =>
      o.t === 'path'
        ? { t: 'path', op: { ...o, p: o.p.map((sg) => [sg[0], ...sg.slice(1).map((v, i) => ((v as number) - (i % 2 ? oy : ox)) / s)] as Seg) } }
        : { t: 'txt', op: { ...o, x: (o.x - ox) / s, y: (o.y - oy) / s } },
    );
    const cotas = cotasVista(vo.map((o): Elem => (o.t === 'path' ? { t: 'path', op: o } : { t: 'txt', op: o })));
    const nombre = t.v.replace(/^.*: /, '');
    vistas.push({
      nombre: t.v,
      etiquetas: [t, ...(acompana.get(t) ?? [])].map((e) => ({ ...e, x: e.x - ox, y: e.y - oy })),
      elems,
      cotas,
      ejes: ejesVista(nombre, forma, elems, cotas, fuente.medidas),
      origen: { x: ox, y: oy },
    });
  }

  // Despiece: piezas (contorno oscuro con su etiqueta) y notas.
  const piezas: Pieza[] = [];
  const notas: OpTexto[] = [];
  let escalaDespiece = esc.despiece ?? escalaVistas;
  if (despT) {
    const trazos = enDespiece.filter((o): o is OpTrazo => o.t === 'path');
    const textos = enDespiece.filter(esTexto);
    const etiquetas = textos.filter((o) => o.b && Math.abs(o.s - 4.6) < 0.05 && /^Ø?\d+(?:,\d+)?(?:x\d+(?:,\d+)?)?$/.test(o.v));
    const tomados = new Set<Op>();
    const grupos: { et: OpTexto; caja: Caja; contorno: OpTrazo; trazos: OpTrazo[]; cant: OpTexto | null; desc: OpTexto | null }[] = [];
    for (const et of etiquetas) {
      // El contorno: el trazo oscuro más chico que contiene la etiqueta, o el que queda justo arriba.
      const cand = trazos
        .filter((o) => o.g === GRIS_PIEZA && !o.d.length)
        .map((o) => ({ o, c: cajaTrazo(o) }))
        .filter(({ c }) => (et.x >= c.x0 - 1 && et.x <= c.x1 && et.y >= c.y0 && et.y <= c.y1 + 1) || (et.y > c.y1 && et.y - c.y1 < 8 && et.x >= c.x0 - 2 && et.x <= c.x1));
      cand.sort((a, b) => (a.c.x1 - a.c.x0) * (a.c.y1 - a.c.y0) - (b.c.x1 - b.c.x0) * (b.c.y1 - b.c.y0));
      const k = cand.find(({ o }) => !tomados.has(o));
      if (!k) continue;
      tomados.add(k.o);
      tomados.add(et);
      const cerca = (o: OpTexto) => !tomados.has(o) && o.y > et.y && o.y - et.y < 11 && Math.abs(o.x - et.x) < 25;
      const cant = textos.find((o) => cerca(o) && /^x\d+$/.test(o.v) && Math.abs(o.s - 3.8) < 0.05) ?? null;
      if (cant) tomados.add(cant);
      const debajo = (o: OpTexto) => !tomados.has(o) && o.y > k.c.y1 && o.y - k.c.y1 < 10 && o.x >= k.c.x0 - 4 && o.x <= k.c.x1;
      const desc = textos.find((o) => (cerca(o) || debajo(o)) && Math.abs(o.s - 3.4) < 0.05 && !o.b) ?? null;
      if (desc) tomados.add(desc);
      grupos.push({ et, caja: k.c, contorno: k.o, trazos: [k.o], cant, desc });
    }
    // Trazos de adentro de cada pieza (líneas punteadas, marcas).
    for (const o of trazos) {
      if (tomados.has(o)) continue;
      const c = cajaTrazo(o);
      const g = grupos.find((g) => c.x0 >= g.caja.x0 - 0.5 && c.x1 <= g.caja.x1 + 0.5 && c.y0 >= g.caja.y0 - 0.5 && c.y1 <= g.caja.y1 + 0.5);
      if (g) {
        g.trazos.push(o);
        tomados.add(o);
      }
    }
    // Escala del despiece: la del subtítulo, o la que dan las piezas.
    if (!esc.despiece) {
      const rs = grupos.map((g) => {
        const [a] = medidasEtiqueta(g.et.v);
        const w = g.caja.x1 - g.caja.x0;
        return w / a;
      });
      escalaDespiece = redondearEscala(mediana(rs) || escalaVistas);
    }
    for (const g of grupos) {
      const [a, b, redonda] = medidasEtiqueta(g.et.v);
      const w = (g.caja.x1 - g.caja.x0) / escalaDespiece;
      const h = (g.caja.y1 - g.caja.y0) / escalaDespiece;
      const girada = !redonda && Math.abs(w - b) + Math.abs(h - a) < Math.abs(w - a) + Math.abs(h - b) - 0.5;
      piezas.push({
        ancho: a,
        alto: b,
        redonda,
        girada,
        trazos: g.trazos.map((o) => ({
          ...o,
          p: o.p.map((sg) => [sg[0], ...sg.slice(1).map((v, i) => ((v as number) - (i % 2 ? g.caja.y0 : g.caja.x0)) / escalaDespiece)] as Seg),
        })),
        cant: g.cant?.v ?? 'x1',
        desc: g.desc?.v ?? null,
      });
    }
    for (const o of textos) if (!tomados.has(o)) notas.push(o);
    notas.sort((a, b) => a.y - b.y || a.x - b.x);
  }

  // Plano armado con otro formato de despiece (p. ej. otro tamaño de letra): solo sirve para bajarlo tal cual.
  if (despT && !piezas.length) return null;
  return {
    fuente,
    forma,
    medidas: fuente.medidas,
    variante: varianteDe(fuente.archivo),
    cabecera,
    escalaVistas,
    escalaDespiece,
    vistas,
    despiece: despT ? { etiquetas: [despT, ...(acompana.get(despT) ?? [])].map((e) => ({ ...e, x: e.x - despT.x, y: e.y - despT.y })), x: despT.x, y: despT.y } : null,
    piezas,
    notas,
  };
}

/** "120x80" → [120, 80, false]; "Ø125" → [125, 125, true]. */
export function medidasEtiqueta(v: string): [number, number, boolean] {
  const m = v.match(/^(Ø)?(\d+(?:,\d+)?)(?:x(\d+(?:,\d+)?))?$/);
  if (!m) return [0, 0, false];
  const a = num(m[2]);
  return [a, m[3] ? num(m[3]) : a, !!m[1] || !m[3]];
}

function mediana(xs: number[]) {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

function redondearEscala(mmPorCm: number) {
  const den = 10 / mmPorCm;
  const e = ESCALAS.reduce((a, b) => (Math.abs(b - den) < Math.abs(a - den) ? b : a));
  return 10 / e;
}

const esLineaCota = (o: OpTrazo) =>
  o.g === GRIS_COTA && o.p.length === 2 && o.p[0][0] === 'm' && o.p[1][0] === 'l' && !o.d.length;

/** Cotas sin escala (para estimarla): largo en mm entre marcas y el número que dice. */
function cotasMm(ops: Op[]): { largo: number; valor: number }[] {
  const elems: Elem[] = ops.map((o) => (o.t === 'path' ? { t: 'path', op: o } : { t: 'txt', op: o }));
  return cotasVista(elems).map((c) => {
    const ea = elems[c.a.e] as { op: OpTrazo };
    const eb = elems[c.b.e] as { op: OpTrazo };
    return { largo: Math.abs((eb.op.p[c.b.s][c.b.k] as number) - (ea.op.p[c.a.s][c.a.k] as number)), valor: num((elems[c.texto].op as OpTexto).v) };
  });
}

/**
 * Busca las cotas de una vista: cada número suelto junto a una línea fina horizontal o vertical,
 * entre las dos marcas (líneas perpendiculares o extremos) que lo encierran.
 * Sirve tanto en mm como en cm: las tolerancias son relativas al tamaño del texto.
 */
export function cotasVista(elems: Elem[]): Cota[] {
  const lineas = elems
    .map((e, i) => ({ e, i }))
    .filter((x): x is { e: { t: 'path'; op: OpTrazo }; i: number } => x.e.t === 'path' && esLineaCota(x.e.op))
    .map(({ e, i }) => {
      const [, x0, y0] = e.op.p[0] as [string, number, number];
      const [, x1, y1] = e.op.p[1] as [string, number, number];
      return { i, x0, y0, x1, y1, h: Math.abs(y0 - y1) < 1e-6, v: Math.abs(x0 - x1) < 1e-6 };
    });
  // Unidad de la vista: en cm el texto mide lo mismo en mm, así que se usa el largo típico de las líneas.
  const cotas: Cota[] = [];
  const usadas = new Set<number>();
  elems.forEach((e, ti) => {
    if (e.t !== 'txt' || !R_NUM.test(e.op.v)) return;
    const t = e.op;
    const tam = t.s;
    const ancho = t.v.length * tam * 0.556;
    const best: { c: Cota; d: number }[] = [];
    for (const L of lineas) {
      if (L.h) {
        const cx = t.x + ancho / 2;
        if (cx < Math.min(L.x0, L.x1) - 0.1 || cx > Math.max(L.x0, L.x1) + 0.1) continue;
        const d = L.y0 - t.y; // texto arriba de la línea (y hacia abajo)
        if (d < -0.2 * tam || d > 1.2 * tam) continue;
        const marcas = marcasDe(elems, lineas, L, 'x');
        const ant = marcas.filter((m) => m.v <= cx).sort((a, b) => b.v - a.v)[0];
        const sig = marcas.filter((m) => m.v >= cx).sort((a, b) => a.v - b.v)[0];
        if (ant && sig && sig.v - ant.v > 0) best.push({ c: { texto: ti, linea: L.i, eje: 'x', a: ant.r, b: sig.r, lado: 'antes' }, d: Math.abs(d) });
      } else if (L.v) {
        const cy = t.y - tam * 0.35;
        if (cy < Math.min(L.y0, L.y1) - 0.1 || cy > Math.max(L.y0, L.y1) + 0.1) continue;
        const dDer = t.x - L.x0;
        const dIzq = L.x0 - (t.x + ancho);
        let lado: 'antes' | 'despues';
        let d: number;
        if (dDer >= -0.2 * tam && dDer <= 1.2 * tam) {
          lado = 'despues';
          d = dDer;
        } else if (dIzq >= -0.3 * tam && dIzq <= 1.2 * tam) {
          lado = 'antes';
          d = dIzq;
        } else continue;
        const marcas = marcasDe(elems, lineas, L, 'y');
        const ant = marcas.filter((m) => m.v <= cy).sort((a, b) => b.v - a.v)[0];
        const sig = marcas.filter((m) => m.v >= cy).sort((a, b) => a.v - b.v)[0];
        if (ant && sig && sig.v - ant.v > 0) best.push({ c: { texto: ti, linea: L.i, eje: 'y', a: ant.r, b: sig.r, lado }, d: Math.abs(d) });
      }
    }
    best.sort((a, b) => a.d - b.d);
    if (best[0]) {
      cotas.push(best[0].c);
      usadas.add(best[0].c.linea);
    }
  });
  return cotas;
}

type LineaCota = { i: number; x0: number; y0: number; x1: number; y1: number; h: boolean; v: boolean };

/** Marcas sobre una línea de cota: sus extremos y las líneas finas perpendiculares que la cruzan o tocan. */
function marcasDe(elems: Elem[], lineas: LineaCota[], L: LineaCota, eje: 'x' | 'y'): { v: number; r: Ref }[] {
  const out: { v: number; r: Ref }[] = [];
  const k = eje === 'x' ? 1 : 2;
  out.push({ v: eje === 'x' ? L.x0 : L.y0, r: { e: L.i, s: 0, k } });
  out.push({ v: eje === 'x' ? L.x1 : L.y1, r: { e: L.i, s: 1, k } });
  const lo = eje === 'x' ? Math.min(L.x0, L.x1) : Math.min(L.y0, L.y1);
  const hi = eje === 'x' ? Math.max(L.x0, L.x1) : Math.max(L.y0, L.y1);
  const pos = eje === 'x' ? L.y0 : L.x0;
  const tol = (hi - lo) * 0.03 + 0.05;
  for (const M of lineas) {
    if (M.i === L.i) continue;
    const perp = eje === 'x' ? M.v : M.h;
    if (!perp) continue;
    const v = eje === 'x' ? M.x0 : M.y0;
    if (v < lo - 1e-6 || v > hi + 1e-6) continue;
    const a = eje === 'x' ? Math.min(M.y0, M.y1) : Math.min(M.x0, M.x1);
    const b = eje === 'x' ? Math.max(M.y0, M.y1) : Math.max(M.x0, M.x1);
    if (pos < a - tol || pos > b + tol) continue;
    out.push({ v, r: { e: M.i, s: 0, k } });
  }
  // sin repetidos (dos marcas en el mismo lugar)
  out.sort((a, b) => a.v - b.v);
  return out.filter((m, i) => i === 0 || Math.abs(m.v - out[i - 1].v) > 1e-4);
}

/** Qué medida corre en cada eje de la vista: la que coincide con una cota general, o la habitual del tipo de vista. */
function ejesVista(nombre: string, forma: Forma, elems: Elem[], cotas: Cota[], medidas: number[]): { x?: Clave; y?: Clave } {
  const claves = CLAVES[forma];
  const out: { x?: Clave; y?: Clave } = {};
  for (const eje of ['x', 'y'] as const) {
    const vals = cotas.filter((c) => c.eje === eje).map((c) => num((elems[c.texto].op as OpTexto).v));
    const max = Math.max(0, ...vals);
    const iguales = claves.filter((k, i) => vals.some((v) => Math.abs(v - medidas[i]) < 0.05));
    // La más grande de las que coinciden (la cota general suele ser la mayor).
    const c = iguales.sort((a, b) => Math.abs(medidas[claves.indexOf(b)] - max) - Math.abs(medidas[claves.indexOf(a)] - max)).reverse()[0];
    if (c && !(c === 'H' && /PLANTA|SUPERIOR/.test(nombre))) out[eje] = c;
  }
  const n = nombre.toUpperCase();
  const plantaX: Clave = forma === 'redonda' ? 'D' : 'L';
  const plantaY: Clave = forma === 'redonda' ? 'D' : 'P';
  const habitual: { x: Clave; y: Clave } =
    /PLANTA|SUPERIOR/.test(n)
      ? { x: plantaX, y: plantaY }
      : /COSTADO|LATERAL/.test(n)
        ? { x: plantaY, y: 'H' }
        : { x: forma === 'espejo' ? 'L' : plantaX, y: 'H' };
  if (forma === 'espejo') return { x: out.x ?? 'L', y: out.y ?? 'H' };
  return { x: out.x ?? habitual.x, y: out.y ?? (out.x === habitual.y && habitual.x !== out.x ? habitual.x : habitual.y) };
}
