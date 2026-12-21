// Adapta un plano a otra medida a partir de los planos que ya existen del mismo modelo.
//
// Cada número del plano (cada coordenada en cm de las vistas, cada medida de pieza, cada número
// de las notas) se compara entre los planos de referencia. Si cambia con el largo, la profundidad
// o el alto de forma lineal (por ejemplo "alto − 1" o "8 cm del borde"), se usa esa regla; si hay
// un solo plano, se estira en proporción, que es lo mismo que hacía el plano original cuando no
// tenía una medida. Las cotas se vuelven a medir sobre el dibujo nuevo, así siempre coinciden.
import { CLAVES, esTexto, num, type Analisis, type Clave, type Pieza, type Vista } from './analizar';
import type { OpTexto, OpTrazo, Seg } from './tipos';

type Slot = {
  tipo: 'coord' | 'num';
  /** La medida que corre en ese eje (para las vistas), si se sabe. */
  dim?: Clave;
  /** Para estirar en proporción: coordenada de una vista (respecto de su origen). */
  vista?: boolean;
  get: () => number;
  set: (v: number) => void;
};

const NUMEROS = /\d+(?:,\d+)?/g;
const plantilla = (s: string) => s.replace(NUMEROS, '#');
const numeros = (s: string) => (s.match(NUMEROS) ?? []).map(num);
const conNumeros = (s: string, vs: number[]) => {
  let i = 0;
  return s.replace(NUMEROS, () => fmt(vs[i++]));
};

/** 84.5 → "84,5"; 27.25 → "27,25"; 30 → "30". */
export function fmt(v: number): string {
  const r = Math.round(v * 100) / 100;
  const s = Number.isInteger(r) ? String(r) : String(r);
  return s.replace('.', ',');
}
/** Medida de pieza: al medio centímetro no; a una décima, como los planos originales. */
const redondearMedida = (v: number) => Math.round(v * 10) / 10;

/** Recorre todos los números ajustables de un análisis, siempre en el mismo orden. */
function slots(a: Analisis, saltarTrazos: Set<number> = new Set()): Slot[] {
  const out: Slot[] = [];
  for (const v of a.vistas) {
    const cotaTexto = new Set(v.cotas.map((c) => c.texto));
    v.elems.forEach((e, ei) => {
      if (e.t === 'path') {
        for (const sg of e.op.p)
          for (let k = 1; k < sg.length; k++) {
            const eje = k % 2 ? 'x' : 'y';
            out.push({ tipo: 'coord', vista: true, dim: v.ejes[eje], get: () => sg[k] as number, set: (x) => (sg[k] = x) });
          }
      } else {
        const t = e.op;
        out.push({ tipo: 'coord', vista: true, dim: v.ejes.x, get: () => t.x, set: (x) => (t.x = x) });
        out.push({ tipo: 'coord', vista: true, dim: v.ejes.y, get: () => t.y, set: (x) => (t.y = x) });
        if (!cotaTexto.has(ei)) textoSlots(t, out);
      }
    });
  }
  a.piezas.forEach((p, pi) => {
    out.push({ tipo: 'num', get: () => p.ancho, set: (x) => (p.ancho = x) });
    out.push({ tipo: 'num', get: () => p.alto, set: (x) => (p.alto = x) });
    if (!saltarTrazos.has(pi))
      for (const t of p.trazos)
        for (const sg of t.p) for (let k = 1; k < sg.length; k++) out.push({ tipo: 'coord', get: () => sg[k] as number, set: (x) => (sg[k] = x) });
  });
  return out;
}

function textoSlots(t: { v: string }, out: Slot[], alCambiar?: () => void) {
  const ns = numeros(t.v);
  ns.forEach((_, i) =>
    out.push({
      tipo: 'num',
      get: () => numeros(t.v)[i],
      set: (x) => {
        const vs = numeros(t.v);
        vs[i] = x;
        t.v = conNumeros(t.v, vs);
        alCambiar?.();
      },
    }),
  );
}

/** Firma de la estructura: dos planos con la misma firma se pueden comparar número por número. */
export function firma(a: Analisis): string {
  const partes: string[] = [];
  for (const v of a.vistas) {
    partes.push('V' + v.nombre);
    const cotaTexto = new Set(v.cotas.map((c) => c.texto));
    v.elems.forEach((e, i) => partes.push(e.t === 'path' ? 'p' + e.op.p.map((s) => s[0]).join('') : 't' + (cotaTexto.has(i) ? '#' : plantilla(e.op.v))));
  }
  // Las piezas cuentan por cantidad y forma; su contorno y las notas pueden variar entre medidas.
  for (const p of a.piezas) partes.push('P' + (p.redonda ? 'o' : 'r') + (p.girada ? 'g' : ''));
  return partes.join(';');
}

/** Copia profunda (los análisis se modifican al ajustar). */
export const clonar = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// ---------------------------------------------------------------------------------------------
// Ajuste de un número a partir de varias muestras
// ---------------------------------------------------------------------------------------------

/** Mínimos cuadrados: y ≈ a + Σ b_j x_j. Devuelve coeficientes [a, ...b] o null. */
function minimos(X: number[][], y: number[]): number[] | null {
  const n = y.length;
  const m = (X[0]?.length ?? 0) + 1;
  if (n < m) return null;
  const A = X.map((r) => [1, ...r]);
  // Ecuaciones normales con un poco de regularización para no romper con columnas casi iguales.
  const M = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => A.reduce((s, r) => s + r[i] * r[j], 0) + (i === j && i > 0 ? 1e-9 : 0)));
  const v = Array.from({ length: m }, (_, i) => A.reduce((s, r, k) => s + r[i] * y[k], 0));
  // Gauss
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    [v[c], v[p]] = [v[p], v[c]];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < m; k++) M[r][k] -= f * M[c][k];
      v[r] -= f * v[c];
    }
  }
  return v.map((x, i) => x / M[i][i]);
}

function subconjuntos<T>(xs: T[]): T[][] {
  const out: T[][] = [[]];
  for (const x of xs) for (const s of [...out]) out.push([...s, x]);
  return out.sort((a, b) => a.length - b.length);
}

/**
 * Valor de un número para la medida pedida, dadas sus muestras. Prueba reglas de la más simple
 * a la más compleja y se queda con la primera que reproduce todas las muestras:
 *   fijo → medida ± k (o − medida) → media medida ± k → proporción → lineal en una medida → lineal en varias.
 * Entre reglas del mismo tipo prefiere la medida del eje (en las vistas) y el desfasaje más chico.
 */
function ajustar(ys: number[], X: number[][], objetivo: number[], varian: number[], tol: number, tipo: 'coord' | 'num', prefer?: number): number {
  const n = ys.length;
  if (n === 1) return ys[0];
  const res = (f: (r: number[]) => number) => Math.max(...ys.map((y, i) => Math.abs(y - f(X[i]))));
  const prom = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const orden = [...varian].sort((a, b) => (a === prefer ? -1 : b === prefer ? 1 : 0));

  // fijo
  if (res(() => prom(ys)) <= tol) return prom(ys);
  // medida ± k, media medida ± k (y con signo menos)
  for (const coefs of [[1, -1], [0.5, -0.5]]) {
    let mejor: { v: number; k: number; j: number } | null = null;
    for (const j of orden)
      for (const b of coefs) {
        const k = prom(ys.map((y, i) => y - b * X[i][j]));
        if (res((r) => k + b * r[j]) > tol) continue;
        const cand = { v: k + b * objetivo[j], k: Math.abs(k), j };
        if (!mejor || (j === prefer && mejor.j !== prefer) || ((j === prefer) === (mejor.j === prefer) && cand.k < mejor.k - 1e-9)) mejor = cand;
      }
    if (mejor) return mejor.v;
  }
  // proporción
  for (const j of orden) {
    if (X.some((r) => !r[j])) continue;
    const q = prom(ys.map((y, i) => y / X[i][j]));
    if (res((r) => q * r[j]) <= tol) return q * objetivo[j];
  }
  // lineal (verificado con más muestras que incógnitas)
  for (const S of subconjuntos(orden).filter((S) => S.length > 0)) {
    if (n <= S.length + 1) continue;
    const c = minimos(X.map((r) => S.map((j) => r[j])), ys);
    if (!c) continue;
    const f = (r: number[]) => c[0] + S.reduce((s, j, k) => s + c[k + 1] * r[j], 0);
    if (res(f) <= tol) return f(objetivo);
  }
  // Con dos referencias: recta entre las dos, con la medida del eje o, si no, la primera que no sea el alto.
  if (n === 2 && varian.length) {
    const j = prefer != null && varian.includes(prefer) ? prefer : (varian.find((x) => x !== varian[varian.length - 1] || varian.length === 1) ?? varian[0]);
    const d = X[1][j] - X[0][j];
    if (Math.abs(d) > 1e-9) return ys[0] + ((ys[1] - ys[0]) * (objetivo[j] - X[0][j])) / d;
  }
  // Ninguna regla exacta. Coordenadas: la mejor aproximación lineal; medidas: la del plano más cercano
  // (suelen ser decisiones de diseño por escalones, como las bases de la Aire).
  if (tipo === 'coord' && varian.length) {
    const S = n > varian.length + 1 ? varian : orden.slice(0, Math.max(1, n - 2));
    const c = minimos(X.map((r) => S.map((j) => r[j])), ys);
    if (c) return c[0] + S.reduce((s, j, k) => s + c[k + 1] * objetivo[j], 0);
  }
  let k = 0;
  let dk = Infinity;
  X.forEach((r, i) => {
    const d = r.reduce((s, x, j) => s + Math.abs(x - objetivo[j]) / (x || 1), 0);
    if (d < dk) {
      dk = d;
      k = i;
    }
  });
  return ys[k];
}

// ---------------------------------------------------------------------------------------------
// Adaptar
// ---------------------------------------------------------------------------------------------

export type Adaptado = {
  plano: Analisis; // con los números ya cambiados (medidas = las pedidas)
  referencias: Analisis[];
  /** "regla" si hubo varios planos para comparar; "proporcion" si se estiró uno solo. */
  metodo: 'regla' | 'proporcion';
};

/**
 * @param refs planos del mismo modelo y estructura (misma firma)
 * @param objetivo medidas pedidas, en el orden de CLAVES[forma]
 */
export function adaptar(refs: Analisis[], objetivo: number[]): Adaptado {
  const forma = refs[0].forma;
  const claves = CLAVES[forma];
  // La muestra más parecida es la base (textos, layout de referencia).
  const dist = (a: Analisis) => a.medidas.reduce((s, x, j) => s + Math.abs(x - objetivo[j]) / (x || 1), 0);
  const orden = [...refs].sort((a, b) => dist(a) - dist(b));
  const base = clonar(orden[0]);
  const X = orden.map((r) => r.medidas);
  const varian = claves.map((_, j) => j).filter((j) => Math.max(...X.map((r) => r[j])) - Math.min(...X.map((r) => r[j])) > 0.01);
  const fijas = claves.map((_, j) => j).filter((j) => !varian.includes(j) && Math.abs(objetivo[j] - X[0][j]) > 1e-6);
  // Medidas que no cambian ni en las referencias ni en lo pedido: un número igual a una de ellas se queda.
  const quietas = claves.map((_, j) => j).filter((j) => !varian.includes(j) && !fijas.includes(j));

  // Contornos de pieza que no se dibujaron igual en todas las referencias: se usa el del plano más parecido, estirado.
  const trazosDe = (a: Analisis, i: number) => a.piezas[i].trazos.map((t) => t.p.map((s) => s[0]).join('')).join('|');
  const saltar = new Set(base.piezas.map((_, i) => i).filter((i) => orden.some((r) => trazosDe(r, i) !== trazosDe(orden[0], i))));
  const sb = slots(base, saltar);
  const ss = orden.map((r) => slots(clonar(r), saltar));
  // Ancho y alto "de la regla" de cada pieza antes de extender (para estirar el contorno después).
  const constante = sb.map((_, i) => {
    const ys = ss.map((x) => x[i].get());
    return Math.max(...ys) - Math.min(...ys) < 1e-6;
  });
  const valores = sb.map((s, i) => {
    const ys = ss.map((x) => x[i].get());
    const prefer = s.dim ? claves.indexOf(s.dim) : undefined;
    return ajustar(ys, X, objetivo, varian, s.tipo === 'coord' ? 0.06 : 0.1, s.tipo, prefer);
  });
  sb.forEach((s, i) => s.set(valores[i]));
  // Formas orgánicas (muchas curvas): los puntos de control de dos planos no siempre se corresponden,
  // así que se toma la forma del plano más parecido y se lleva a la caja que dio el ajuste.
  const cercano = orden[0];
  base.vistas.forEach((v, vi) =>
    v.elems.forEach((e, ei) => {
      const r = cercano.vistas[vi]?.elems[ei];
      if (e.t === 'path' && r?.t === 'path') llevarForma(e.op, r.op);
    }),
  );
  base.piezas.forEach((p, pi) => {
    if (saltar.has(pi)) return;
    p.trazos.forEach((t, ti) => {
      const r = cercano.piezas[pi]?.trazos[ti];
      if (r) llevarForma(t, r);
    });
  });
  // Números de las notas y descripciones: se ajustan si el texto es el mismo en todas las referencias.
  const ajustarTexto = (v: string, otros: (string | null | undefined)[]) => {
    if (otros.some((o) => o == null || plantilla(o) !== plantilla(v))) return { v, fijo: true };
    const ns = numeros(v).map((_, k) => ajustar(otros.map((o) => numeros(o!)[k]), X, objetivo, varian, 0.06, 'num'));
    const constante = numeros(v).every((_, k) => new Set(otros.map((o) => numeros(o!)[k])).size === 1);
    return { v: conNumeros(v, ns), fijo: constante };
  };
  const textoFijo = new Set<{ v: string } | Pieza>();
  base.notas.forEach((n, i) => {
    if (/^Total:/.test(n.v)) return;
    const r = ajustarTexto(n.v, orden.map((o) => o.notas[i]?.v));
    n.v = r.v;
    if (r.fijo) textoFijo.add(n);
  });
  base.piezas.forEach((p, i) => {
    if (!p.desc) return;
    const r = ajustarTexto(p.desc, orden.map((o) => o.piezas[i]?.desc));
    p.desc = r.v;
    if (r.fijo) textoFijo.add(p);
  });
  const piezasRegla = base.piezas.map((p) => ({ ancho: p.ancho, alto: p.alto }));

  // Medidas que no cambian entre las referencias pero sí en lo pedido: se extienden.
  if (fijas.length) {
    for (const v of base.vistas) estirarVista(v, claves, X[0], objetivo, fijas);
    // Índice del ancho de cada pieza entre los números ajustables (para saber si variaba entre referencias).
    const idx = new Map<Pieza, number>();
    {
      const marcas = slots(base);
      base.piezas.forEach((p) => {
        const w = p.ancho;
        p.ancho = NaN;
        idx.set(p, marcas.findIndex((m) => Number.isNaN(m.get())));
        p.ancho = w;
      });
    }
    for (const p of base.piezas) {
      const i = idx.get(p)!;
      const otros: number[] = [];
      if (constante[i]) p.ancho = extenderNumero(p.ancho, X[0], objetivo, fijas, claves, true, otros, quietas);
      if (p.redonda) p.alto = p.ancho;
      else if (constante[i + 1]) p.alto = extenderNumero(p.alto, X[0], objetivo, fijas, claves, true, otros, quietas);
    }
    for (const n of base.notas) if (!/^Total:/.test(n.v) && textoFijo.has(n)) n.v = conNumeros(n.v, numeros(n.v).map((x) => extenderNumero(x, X[0], objetivo, fijas, claves, false, [], quietas)));
    for (const p of base.piezas) if (p.desc && textoFijo.has(p)) p.desc = conNumeros(p.desc, numeros(p.desc).map((x) => extenderNumero(x, X[0], objetivo, fijas, claves, false, [], quietas)));
  }
  base.piezas.forEach((p, i) => {
    p.ancho = redondearMedida(p.ancho);
    p.alto = p.redonda ? p.ancho : redondearMedida(p.alto);
    estirarPieza(p, piezasRegla[i].ancho, piezasRegla[i].alto);
  });
  base.medidas = objetivo;
  return { plano: base, referencias: orden, metodo: varian.length ? 'regla' : 'proporcion' };
}

/** Si el trazo es una forma con muchas curvas, lo reemplaza por la forma de referencia estirada a su caja. */
function llevarForma(op: OpTrazo, ref: OpTrazo) {
  if (op.p.filter((s) => s[0] === 'c').length < 4) return;
  const caja = (o: OpTrazo) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const s of o.p) for (let k = 1; k < s.length; k++) (k % 2 ? xs : ys).push(s[k] as number);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const a = caja(op);
  const b = caja(ref);
  const fx = (b.x1 - b.x0) > 1e-9 ? (a.x1 - a.x0) / (b.x1 - b.x0) : 1;
  const fy = (b.y1 - b.y0) > 1e-9 ? (a.y1 - a.y0) / (b.y1 - b.y0) : 1;
  op.p = ref.p.map((s) => [s[0], ...s.slice(1).map((v, k) => (k % 2 ? a.y0 + ((v as number) - b.y0) * fy : a.x0 + ((v as number) - b.x0) * fx))] as Seg);
}

/** Estira en proporción los ejes de la vista que corresponden a medidas fijas en las referencias. */
function estirarVista(v: Vista, claves: Clave[], ref: number[], obj: number[], fijas: number[]) {
  const f = { x: 1, y: 1 };
  for (const eje of ['x', 'y'] as const) {
    const c = v.ejes[eje];
    const j = c ? claves.indexOf(c) : -1;
    if (j >= 0 && fijas.includes(j)) f[eje] = obj[j] / ref[j];
  }
  if (f.x === 1 && f.y === 1) return;
  for (const e of v.elems) {
    if (e.t === 'path') for (const sg of e.op.p) for (let k = 1; k < sg.length; k++) sg[k] = (sg[k] as number) * (k % 2 ? f.x : f.y);
    else {
      e.op.x *= f.x;
      e.op.y *= f.y;
    }
  }
}

/**
 * Un número que no varía entre las referencias, para una medida que sí cambia:
 * si es esa medida (o esa medida menos 1, 2, 3 cm), se corre igual; si es la mitad, la mitad.
 * Para las medidas de pieza, si no tiene relación directa, va en proporción a la medida más parecida.
 */
function extenderNumero(n: number, ref: number[], obj: number[], fijas: number[], claves: Clave[], pieza: boolean, usadas: number[], quietas: number[] = []): number {
  let mejor: { v: number; k: number; j: number } | null = null;
  // Relación directa: la medida, o un poco menos (alto − 1 de las bases, largo − 2 de un estante…).
  // A igual distancia gana la medida que cambia.
  for (const j of [...fijas, ...quietas]) {
    const d = ref[j];
    const k = n - d;
    if (k <= 0.2 && k >= -5 && (!mejor || Math.abs(k) < Math.abs(mejor.k) - 1e-9)) mejor = { v: obj[j] + k, k, j };
  }
  if (mejor) {
    usadas.push(mejor.j);
    return fijas.includes(mejor.j) ? mejor.v : n;
  }
  for (const j of fijas) {
    const k = n - ref[j] / 2;
    if (Math.abs(k) <= 1.5 && n >= 8) {
      usadas.push(j);
      return obj[j] / 2 + k;
    }
  }
  if (!pieza || n < 12) return n;
  // Proporción: la medida (de las que cambian) más parecida, sin repetir la que ya usó la otra medida de la pieza.
  const cand = fijas.filter((j) => !usadas.includes(j) && !(claves[j] === 'H' && fijas.length > 1 && usadas.length === 0 && n < ref[j] * 0.6));
  const lista = cand.length ? cand : fijas;
  const j = lista.sort((a, b) => Math.abs(Math.log(n / ref[a])) - Math.abs(Math.log(n / ref[b])))[0];
  usadas.push(j);
  return (n * obj[j]) / ref[j];
}

/**
 * Lleva el contorno de una pieza (dibujado para ancho0 × alto0) a su medida nueva.
 * Las puntas (radios, curvas de los bordes) mantienen su tamaño: se estira el centro.
 */
function estirarPieza(p: Pieza, ancho0: number, alto0: number) {
  const w0 = p.girada ? alto0 : ancho0;
  const h0 = p.girada ? ancho0 : alto0;
  const w1 = p.girada ? p.alto : p.ancho;
  const h1 = p.girada ? p.ancho : p.alto;
  if (Math.abs(w0 - w1) < 1e-6 && Math.abs(h0 - h1) < 1e-6) return;
  const mapa = (a0: number, a1: number) => {
    if (p.redonda) return (x: number) => (x * a1) / a0;
    const m = Math.min(a0 * 0.3, a1 * 0.3, 12);
    return (x: number) => (x <= m ? x : x >= a0 - m ? a1 - (a0 - x) : m + ((x - m) * (a1 - 2 * m)) / (a0 - 2 * m || 1));
  };
  const fx = mapa(w0, w1);
  const fy = mapa(h0, h1);
  for (const t of p.trazos) for (const sg of t.p) for (let k = 1; k < sg.length; k++) sg[k] = k % 2 ? fx(sg[k] as number) : fy(sg[k] as number);
}

export { esTexto, numeros, conNumeros };
export type { OpTexto, OpTrazo, Seg };
