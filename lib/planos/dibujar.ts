// Arma la hoja A3 de un plano adaptado (vistas, cotas, despiece y notas) con el mismo estilo
// que los planos del Drive, y la pasa a PDF.
import {
  PDFDocument,
  StandardFontEmbedder,
  StandardFonts,
  appendBezierCurve,
  beginText,
  closePath,
  concatTransformationMatrix,
  endText,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setDashPattern,
  setFontAndSize,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingGrayscaleColor,
  setFillingGrayscaleColor,
  setTextMatrix,
  showText,
  stroke,
  PDFName,
} from 'pdf-lib';
import { CLAVES, cajaTrazo, type Analisis, type Pieza } from './analizar';
import { fmt, numeros, conNumeros } from './ajustar';
import type { Op, OpTexto, OpTrazo, Seg } from './tipos';

type NombreFuente = Parameters<typeof StandardFontEmbedder.for>[0];
const HELV = StandardFontEmbedder.for(StandardFonts.Helvetica as unknown as NombreFuente);
const HELV_B = StandardFontEmbedder.for(StandardFonts.HelveticaBold as unknown as NombreFuente);
export const anchoTexto = (t: { v: string; s: number; b: boolean }) => (t.b ? HELV_B : HELV).widthOfTextAtSize(t.v, t.s);

const ESCALAS = [5, 7.5, 10, 12.5, 15, 20, 25, 30, 40, 50];
const DERECHA = 405;
const ABAJO = 283;
const GRIS_TEXTO = 0.36;
const GRIS_PIEZA = 0.13;

type Caja = { x0: number; y0: number; x1: number; y1: number };
const unir = (a: Caja, b: Caja): Caja => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const cajaTexto = (t: OpTexto): Caja => ({ x0: t.x, y0: t.y - t.s * 0.75, x1: t.x + anchoTexto(t), y1: t.y + t.s * 0.2 });
const VACIA: Caja = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

/** Lo que va en el pie y el subtítulo del plano adaptado. */
export type InfoHoja = { pie: string };

/** Ops en mm de una vista, con origen en (ox, oy) y escala s (mm/cm). Recalcula las cotas. */
function opsVista(a: Analisis, vi: number, ref: Analisis, s: number, ox: number, oy: number): Op[] {
  const v = a.vistas[vi];
  const rv = ref.vistas[vi];
  const out: Op[] = [];
  const cotas = new Map(v.cotas.map((c) => [c.texto, c]));
  const coord = (e: number, sg: number, k: number) => (v.elems[e] as { op: OpTrazo }).op.p[sg][k] as number;
  const coordRef = (e: number, sg: number, k: number) => (rv.elems[e] as { op: OpTrazo }).op.p[sg][k] as number;
  v.elems.forEach((e, i) => {
    if (e.t === 'path') {
      out.push({ ...e.op, p: e.op.p.map((sg) => [sg[0], ...sg.slice(1).map((x, k) => (k % 2 ? oy : ox) + (x as number) * s)] as Seg) });
      return;
    }
    const c = cotas.get(i);
    if (!c) {
      out.push({ ...e.op, x: ox + e.op.x * s, y: oy + e.op.y * s });
      return;
    }
    // Cota: el número sale del dibujo y se ubica como en el plano de referencia.
    const k = c.eje === 'x' ? 1 : 2;
    const a1 = coord(c.a.e, c.a.s, k);
    const b1 = coord(c.b.e, c.b.s, k);
    const valor = Math.round(Math.abs(b1 - a1) * 10) / 10;
    const t: OpTexto = { ...e.op, v: fmt(valor) };
    const w = anchoTexto(t);
    const rt = rv.elems[i].op as OpTexto;
    const rs = ref.escalaVistas;
    const L = (v.elems[c.linea] as { op: OpTrazo }).op;
    const rL = (rv.elems[c.linea] as { op: OpTrazo }).op;
    if (c.eje === 'x') {
      const ly = oy + (L.p[0][2] as number) * s;
      const dy = ((rL.p[0][2] as number) - rt.y) * rs; // mm entre la línea y el texto
      t.x = ox + ((a1 + b1) / 2) * s - w / 2;
      t.y = ly - dy;
    } else {
      const lx = ox + (L.p[0][1] as number) * s;
      const ra = coordRef(c.a.e, c.a.s, 2);
      const rb = coordRef(c.b.e, c.b.s, 2);
      const dy = (rt.y - (ra + rb) / 2) * rs;
      t.y = oy + ((a1 + b1) / 2) * s + dy;
      if (c.lado === 'despues') t.x = lx + (rt.x - (rL.p[0][1] as number)) * rs;
      else {
        const rw = anchoTexto(rt);
        const gap = ((rL.p[0][1] as number) - rt.x) * rs - rw;
        t.x = lx - gap - w;
      }
    }
    out.push(t);
  });
  for (const et of v.etiquetas) out.push({ ...et, x: ox + et.x, y: oy + et.y });
  return out;
}

function cajaOps(ops: Op[]): Caja {
  return ops.reduce((c, o) => unir(c, o.t === 'path' ? cajaTrazo(o) : cajaTexto(o)), VACIA);
}

/** Piezas del despiece en filas, como en los planos: de izquierda a derecha y abajo cuando no entran. */
function despiece(a: Analisis, s: number, x0: number, y0: number, notasRef: OpTexto[], ref: Analisis): { ops: Op[]; caja: Caja; piezas: Caja } {
  const ops: Op[] = [];
  let x = x0;
  let y = y0;
  let fila = 0;
  let abajoMax = y0;
  for (const p of a.piezas) {
    const w = (p.girada ? p.alto : p.ancho) * s;
    const h = (p.girada ? p.ancho : p.alto) * s;
    const et = etiquetaPieza(p);
    const anchoEt = Math.max(...et.map(anchoTexto));
    const afuera = h < 14 || w < anchoEt + 2;
    const alto = h + (afuera ? 13 : 0);
    const ocupa = Math.max(w, afuera ? anchoEt : 0);
    if (x > x0 && x + ocupa > DERECHA) {
      x = x0;
      y += fila + 8;
      fila = 0;
    }
    for (const t of p.trazos) ops.push({ ...t, p: t.p.map((sg) => [sg[0], ...sg.slice(1).map((v, k) => (k % 2 ? y : x) + (v as number) * s)] as Seg) });
    const cx = x + w / 2;
    const base = afuera ? y + h + 5 : y + h / 2 - 3.42;
    const dys = [0, 5, 9.6];
    et.forEach((t, i) => ops.push({ ...t, x: afuera ? x : cx - anchoTexto(t) / 2, y: base + dys[i] }));
    fila = Math.max(fila, alto);
    abajoMax = Math.max(abajoMax, y + alto);
    x += ocupa + 8;
  }
  const piezas = cajaOps(ops);
  // Notas: debajo de las piezas, con el mismo espaciado que el original.
  if (notasRef.length) {
    const n0 = notasRef[0];
    const dx = ref.despiece ? ref.despiece.x : n0.x;
    const top = abajoMax + 9;
    a.notas.forEach((n, i) => {
      const r = notasRef[i] ?? n0;
      ops.push({ ...n, x: x0 + (r.x - dx), y: top + (r.y - n0.y) });
    });
  }
  return { ops, caja: cajaOps(ops), piezas };
}

function etiquetaPieza(p: Pieza): OpTexto[] {
  const v = p.redonda ? `Ø${fmt(p.ancho)}` : `${fmt(p.ancho)}x${fmt(p.alto)}`;
  const out: OpTexto[] = [
    { t: 'txt', g: GRIS_PIEZA, b: true, s: 4.6, x: 0, y: 0, v },
    { t: 'txt', g: GRIS_PIEZA, b: false, s: 3.8, x: 0, y: 0, v: p.cant },
  ];
  if (p.desc) out.push({ t: 'txt', g: GRIS_TEXTO, b: false, s: 3.4, x: 0, y: 0, v: p.desc });
  return out;
}

/** "Total: 5 piezas · 1,43 m² de vidrio" con las piezas nuevas. */
function totalNotas(a: Analisis) {
  const piezas = a.piezas.reduce((s, p) => s + (Number(p.cant.replace('x', '')) || 1), 0);
  const m2 = a.piezas.reduce((s, p) => s + (Number(p.cant.replace('x', '')) || 1) * p.ancho * p.alto, 0) / 10000;
  for (const n of a.notas) {
    if (!/^Total:/.test(n.v)) continue;
    const vs = numeros(n.v);
    if (vs.length >= 2) {
      vs[0] = piezas;
      vs[1] = Math.round(m2 * 100) / 100;
      n.v = conNumeros(n.v, vs).replace(/(\d+),(\d)(?=\D*m)/, '$1,$20'); // 1,4 → 1,40
    }
  }
}

const den = (mmPorCm: number) => Math.round((10 / mmPorCm) * 10) / 10;
const textoEscala = (d: number) => fmt(d);

/** Medidas del título: "120 x 80 x 40 cm", "Ø125 x 75 cm". */
export function textoMedidas(a: Analisis, medidas: number[]): string {
  if (a.forma === 'redonda') return `Ø${fmt(medidas[0])} x ${fmt(medidas[1])} cm`;
  return medidas.map(fmt).join(' x ') + ' cm';
}

/** Todas las operaciones de la hoja, en mm. Elige la escala más grande con la que todo entra. */
export function componer(a: Analisis, ref: Analisis, info: InfoHoja): Op[] {
  totalNotas(a);
  const sRef = ref.escalaVistas;
  const dRef = ref.escalaDespiece;
  const candV = [sRef, ...ESCALAS.map((e) => 10 / e).filter((s) => s < sRef - 1e-9)];
  const candD = [dRef, ...ESCALAS.map((e) => 10 / e).filter((s) => s < dRef - 1e-9)];

  // Cajas de referencia (mm) de cada vista y del despiece, para respetar cómo estaban ubicadas.
  const cajasRef = ref.vistas.map((_, i) => cajaOps(opsVista(ref, i, ref, sRef, ref.vistas[i].origen.x, ref.vistas[i].origen.y)));

  let elegido: { ops: Op[]; sv: number; sd: number } | null = null;
  for (const sv of candV) {
    // Ubicación de las vistas: empiezan donde estaban y se corren si la de arriba o la de la izquierda creció.
    const vistas = a.vistas.map((v, i) => {
      const ox = ref.vistas[i].origen.x;
      const oy = ref.vistas[i].origen.y;
      const ops = opsVista(a, i, ref, sv, ox, oy);
      return { ox, oy, ops, caja: cajaOps(ops) };
    });
    for (let it = 0; it < 4; it++) {
      vistas.forEach((v, i) => {
        let dx = 0;
        let dy = 0;
        vistas.forEach((w, j) => {
          if (j === i) return;
          const ri = cajasRef[i];
          const rj = cajasRef[j];
          const debajo = ri.y0 >= rj.y1 - 1 && ri.x0 < rj.x1 && rj.x0 < ri.x1;
          const derecha = ri.x0 >= rj.x1 - 1 && ri.y0 < rj.y1 && rj.y0 < ri.y1;
          if (debajo) dy = Math.max(dy, w.caja.y1 + (ri.y0 - rj.y1) - v.caja.y0);
          if (derecha) dx = Math.max(dx, w.caja.x1 + (ri.x0 - rj.x1) - v.caja.x0);
        });
        if (dx > 0.01 || dy > 0.01) {
          v.ox += dx;
          v.oy += dy;
          v.ops = opsVista(a, i, ref, sv, v.ox, v.oy);
          v.caja = cajaOps(v.ops);
        }
      });
    }
    const todas = vistas.reduce((c, v) => unir(c, v.caja), VACIA);
    if (todas.x1 > DERECHA || todas.y1 > ABAJO || todas.x0 < 15) continue;

    // Despiece: a la derecha de las vistas (o debajo, si así estaba).
    let desp: { ops: Op[]; sd: number } | null = null;
    if (ref.despiece) {
      const cajaRefVistas = cajasRef.reduce(unir, VACIA);
      const aLaDerecha = ref.despiece.x >= cajaRefVistas.x1 - 5;
      let x0 = ref.despiece.x;
      let y0 = ref.despiece.y;
      if (aLaDerecha) x0 = Math.max(x0, todas.x1 + (ref.despiece.x - cajaRefVistas.x1));
      else y0 = Math.max(y0, todas.y1 + (ref.despiece.y - cajaRefVistas.y1));
      for (const sd of candD) {
        const d = despiece(a, sd, x0, y0 + 4, ref.notas, ref);
        if (d.piezas.x1 <= DERECHA + 0.5 && d.caja.x1 <= 417 && d.caja.y1 <= ABAJO) {
          desp = { ops: [...(ref.despiece.etiquetas.map((e) => ({ ...e, x: x0 + e.x, y: y0 + e.y })) as Op[]), ...d.ops], sd };
          break;
        }
      }
      if (!desp) continue;
    }
    elegido = { ops: [...vistas.flatMap((v) => v.ops), ...(desp?.ops ?? [])], sv, sd: desp?.sd ?? sv };
    break;
  }
  if (!elegido) {
    // Último recurso: la escala más chica, aunque algo quede apretado.
    const sv = candV[candV.length - 1];
    const sd = candD[candD.length - 1];
    const ops: Op[] = a.vistas.flatMap((_, i) => opsVista(a, i, ref, sv, ref.vistas[i].origen.x, ref.vistas[i].origen.y));
    if (ref.despiece) ops.push(...ref.despiece.etiquetas.map((e) => ({ ...e, x: ref.despiece!.x + e.x, y: ref.despiece!.y + e.y })), ...despiece(a, sd, ref.despiece.x, ref.despiece.y + 4, ref.notas, ref).ops);
    elegido = { ops, sv, sd };
  }

  // Encabezado: título, medidas nuevas, subtítulo con la escala, raya; y el pie.
  const cab: Op[] = [];
  const [titulo, medidas, ...resto] = a.cabecera;
  const ponerEscala = (v: string) =>
    v
      .replace(/vistas 1:[\d,]+/, `vistas 1:${textoEscala(den(elegido!.sv))}`)
      .replace(/despiece 1:[\d,]+/, `despiece 1:${textoEscala(den(elegido!.sd))}`)
      .replace(/escala 1:[\d,]+/, `escala 1:${textoEscala(den(elegido!.sv))}`);
  if (titulo) cab.push(titulo);
  if (medidas) {
    const sufijo = medidas.v.replace(/^.*?cm/, '');
    const nuevo: OpTexto = { ...medidas, v: textoMedidas(a, a.medidas) + sufijo };
    if (titulo) {
      const rt = ref.cabecera[0];
      const gap = medidas.x - (rt.x + anchoTexto(rt));
      nuevo.x = titulo.x + anchoTexto(titulo) + gap;
    }
    cab.push(nuevo);
  }
  for (const r of resto) cab.push({ ...r, v: ponerEscala(r.v) });
  cab.push({ t: 'path', g: 0.55, w: 0.12, d: [], z: false, p: [['m', 25, 31.5], ['l', 405, 31.5]] });
  cab.push({ t: 'txt', g: GRIS_TEXTO, b: false, s: 2.8, x: 25, y: 289, v: info.pie });
  // La escala también puede estar junto al título del despiece.
  const ops = elegido.ops.map((o) => (o.t === 'txt' && /1:[\d,]+/.test(o.v) && o.y < 285 ? { ...o, v: ponerEscala(o.v) } : o));
  return [...cab, ...ops];
}

/** PDF A3 apaisado con las operaciones (mm, y hacia abajo), igual que los planos originales. */
export async function pdfDeOps(ops: Op[], titulo: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(titulo);
  doc.setProducer('Spazio Design');
  doc.setCreator('Spazio Gestión');
  const page = doc.addPage([1190.551, 841.89]);
  const f1 = await doc.embedFont(StandardFonts.Helvetica);
  const f2 = await doc.embedFont(StandardFonts.HelveticaBold);
  const n1 = page.node.newFontDictionary(f1.name, f1.ref) as PDFName;
  const n2 = page.node.newFontDictionary(f2.name, f2.ref) as PDFName;
  const k = 2.834646;
  const cmds = [pushGraphicsState(), concatTransformationMatrix(k, 0, 0, -k, 0, 841.889764), setLineCap(1), setLineJoin(1)];
  for (const o of ops) {
    if (o.t === 'txt') {
      const f = o.b ? f2 : f1;
      cmds.push(
        beginText(),
        setFillingGrayscaleColor(o.g),
        setFontAndSize(o.b ? n2 : n1, o.s),
        setTextMatrix(1, 0, 0, -1, o.x, o.y),
        showText(f.encodeText(o.v)),
        endText(),
      );
    } else {
      cmds.push(setStrokingGrayscaleColor(o.g), setLineWidth(o.w), setDashPattern(o.d, 0));
      for (const sg of o.p) {
        const v = sg.slice(1) as number[];
        if (sg[0] === 'm') cmds.push(moveTo(v[0], v[1]));
        else if (sg[0] === 'l') cmds.push(lineTo(v[0], v[1]));
        else if (sg[0] === 'c') cmds.push(appendBezierCurve(v[0], v[1], v[2], v[3], v[4], v[5]));
      }
      if (o.z) cmds.push(closePath());
      cmds.push(stroke());
    }
  }
  cmds.push(popGraphicsState());
  page.pushOperators(...cmds);
  return doc.save();
}

export { CLAVES };
