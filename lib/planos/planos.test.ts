import { test } from 'node:test';
import assert from 'node:assert/strict';
import plantillas from './plantillas.json';
import { analizar } from './analizar';
import { adaptar, firma } from './ajustar';
import { componer } from './dibujar';
import { planoPara } from './generar';
import { linkPlano, pedidoPlano, tienePlano } from './catalogo';
import type { OpTexto, PlanoFuente } from './tipos';

const P = plantillas as unknown as PlanoFuente[];
const de = (carpeta: string) => P.filter((p) => p.carpeta === carpeta).map(analizar).filter((a) => a && a.variante === '') as NonNullable<ReturnType<typeof analizar>>[];
const textos = (carpeta: string, medidas: number[]) => {
  const g = de(carpeta);
  const ad = adaptar(g.filter((a) => firma(a) === firma(g[0])), medidas);
  return componer(ad.plano, ad.referencias[0], { pie: '' }).filter((o): o is OpTexto => o.t === 'txt').map((o) => o.v);
};

test('lee los planos del Drive: casi todos con vistas y despiece', () => {
  const as = P.map(analizar);
  const ok = as.filter((a) => a && a.vistas.length && a.piezas.length);
  assert.ok(ok.length >= 150, `solo ${ok.length} planos legibles`);
});

test('si la medida ya existe, se usa el PDF del Drive', async () => {
  const r = await planoPara(P, 'RATONAS/LUNA', [120, 80, 40]);
  assert.equal(r.tipo, 'drive');
  if (r.tipo === 'drive') assert.equal(r.fuente.archivo, '120x80x40.pdf');
  const s = await planoPara(P, 'ALTAS/SOL', [125, 75], '6+6');
  assert.equal(s.tipo, 'drive');
  if (s.tipo === 'drive') assert.equal(s.fuente.archivo, '125x75 (6+6).pdf');
});

test('medida nueva: arma un PDF', async () => {
  const r = await planoPara(P, 'RATONAS/LUNA', [130, 70, 40]);
  assert.equal(r.tipo, 'generado');
  if (r.tipo !== 'generado') return;
  assert.equal(Buffer.from(r.pdf.slice(0, 5)).toString(), '%PDF-');
  assert.equal(r.metodo, 'regla');
  assert.match(r.nombre, /Luna 130x70x40/);
});

test('Luna: tapa con la medida pedida y bases de alto − 1', () => {
  const t = textos('RATONAS/LUNA', [130, 70, 40]);
  assert.ok(t.includes('130 x 70 x 40 cm'));
  assert.ok(t.includes('130x70'));
  assert.ok(t.some((v) => /^\d+(,\d)?x39$/.test(v)), 'bases de 39 de alto');
  assert.ok(t.some((v) => /^Total: 5 piezas/.test(v)));
});

test('Constelación: las patas siguen a 8 cm del borde', () => {
  const t = textos('ALTAS/CONSTELACIÓN', [160, 80, 75]);
  assert.ok(t.includes('160x80'));
  assert.ok(t.includes('128')); // 160 − 4 × 8
  assert.ok(t.includes('48')); // 80 − 4 × 8
});

test('Sol: tapa redonda y bases de 74', () => {
  const t = textos('ALTAS/SOL', [110, 75]);
  assert.ok(t.includes('Ø110 x 75 cm'));
  assert.ok(t.includes('Ø110'));
  assert.ok(t.filter((v) => /x74$/.test(v)).length >= 2);
});

test('un solo plano de referencia: se estira en proporción', async () => {
  const r = await planoPara(P, 'RACKS Y ESTANTERÍAS/HALO', [140, 35, 120]);
  assert.equal(r.tipo, 'generado');
  if (r.tipo === 'generado') assert.equal(r.metodo, 'proporcion');
});

test('todos los modelos se adaptan sin errores, más chicos y más grandes', async () => {
  const carpetas = [...new Set(P.map((p) => p.carpeta))];
  for (const c of carpetas) {
    const m = P.find((p) => p.carpeta === c && p.medidas)?.medidas;
    if (!m) continue;
    for (const f of [0.75, 1.3]) {
      const med = m.map((x, i) => (i === m.length - 1 && m.length > 2 ? x : Math.round(x * f)));
      const r = await planoPara(P, c, med);
      assert.ok(r.tipo === 'generado' || r.tipo === 'sin-plano', `${c} ${med}: ${r.tipo}`);
    }
  }
});

test('catálogo: producto del cotizador → carpeta y medidas', () => {
  assert.deepEqual(pedidoPlano('Mesa Luna', { L: '130', P: 70, H: 40, color: 'gris' }), {
    tipo: 'modelo',
    carpeta: 'RATONAS/LUNA',
    forma: 'rect',
    medidas: [130, 70, 40],
    variante: '',
  });
  const sol = pedidoPlano('Combo Mesa Sol + 4 Sillas Cesca', { D: 110, H: 75, espesor: '6+6' });
  assert.equal(sol.tipo, 'modelo');
  if (sol.tipo === 'modelo') {
    assert.equal(sol.carpeta, 'ALTAS/SOL');
    assert.equal(sol.variante, '6+6');
  }
  assert.equal(pedidoPlano('Mesa Estelar', { D: 50, H: 60, estantes: 2 }).tipo, 'modelo');
  assert.deepEqual(pedidoPlano('Mesa Luna', { L: 130 }), { tipo: 'faltan-medidas', faltan: ['P', 'H'] });
  assert.equal(pedidoPlano('Mesa Binario', {}).tipo, 'solo-drive');
  assert.equal(pedidoPlano('Silla Cesca', {}).tipo, 'sin-modelo');
  assert.ok(tienePlano('Espejo Bote') && !tienePlano('Espejo Gota'));
  assert.equal(linkPlano('Mesa Luna', { L: 130, P: 70, H: 40 }), '/cotizador/plano?producto=Mesa+Luna&L=130&P=70&H=40');
});
