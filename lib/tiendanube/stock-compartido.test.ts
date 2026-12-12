import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularAjustes, cancelacionDevolvioStock, vendidoPorVariante, type ProductoTN } from './stock-compartido';

const P = 347154672;
// Naranja 100x70 ya bajó de 8 a 7 (lo hizo Tienda Nube).
const producto = (stock: Record<number, number | null>): ProductoTN => ({
  id: P,
  attributes: [{ es: 'Color' }, { es: 'Medida' }],
  variants: [
    { id: 1, stock: 1 in stock ? stock[1] : 8, values: [{ es: 'Naranja' }, { es: '100x70x45' }] },
    { id: 2, stock: 2 in stock ? stock[2] : 8, values: [{ es: 'Rojo' }, { es: '100x70x45' }] },
    { id: 3, stock: 3 in stock ? stock[3] : 8, values: [{ es: 'Azul' }, { es: '100x70x45' }] },
    { id: 4, stock: 4 in stock ? stock[4] : 8, values: [{ es: 'Naranja' }, { es: '80x50x45' }] },
    { id: 5, stock: 5 in stock ? stock[5] : 8, values: [{ es: 'Rojo' }, { es: '80x50x45' }] },
  ],
});

test('venta de un color descuenta los demás colores de la misma medida', () => {
  const vendido = vendidoPorVariante(P, [{ product_id: P, variant_id: 1, quantity: 1 }]);
  const a = calcularAjustes(producto({ 1: 7 }), 'Medida', vendido, 'descontar');
  assert.deepEqual(a.map((x) => [x.varianteId, x.despues]), [[2, 7], [3, 7]]);
});

test('no toca la otra medida ni otros productos', () => {
  const vendido = vendidoPorVariante(P, [
    { product_id: P, variant_id: 4, quantity: 1 },
    { product_id: 999, variant_id: 1, quantity: 3 },
  ]);
  const a = calcularAjustes(producto({ 4: 7 }), 'Medida', vendido, 'descontar');
  assert.deepEqual(a.map((x) => [x.varianteId, x.despues]), [[5, 7]]);
});

test('dos colores en la misma orden: cada uno baja por lo vendido del otro', () => {
  const vendido = vendidoPorVariante(P, [
    { product_id: P, variant_id: 1, quantity: 1 },
    { product_id: P, variant_id: 2, quantity: 2 },
  ]);
  // Tienda Nube: naranja 8→7, rojo 8→6. Hay que dejar todos en 5.
  const a = calcularAjustes(producto({ 1: 7, 2: 6 }), 'Medida', vendido, 'descontar');
  assert.deepEqual(a.map((x) => [x.varianteId, x.despues]), [[1, 5], [2, 5], [3, 5]]);
});

test('nunca deja stock negativo y no toca stock infinito', () => {
  const vendido = vendidoPorVariante(P, [{ product_id: P, variant_id: 1, quantity: 2 }]);
  const a = calcularAjustes(producto({ 1: 0, 2: 1, 3: null }), 'Medida', vendido, 'descontar');
  assert.deepEqual(a.map((x) => [x.varianteId, x.despues]), [[2, 0]]);
});

test('cancelación: devuelve solo si Tienda Nube devolvió el stock al color vendido', () => {
  const vendido = vendidoPorVariante(P, [{ product_id: P, variant_id: 1, quantity: 1 }]);
  assert.equal(cancelacionDevolvioStock(producto({ 1: 8, 2: 7, 3: 7 }), 'Medida', vendido), true);
  assert.equal(cancelacionDevolvioStock(producto({ 1: 7, 2: 7, 3: 7 }), 'Medida', vendido), false);
  const a = calcularAjustes(producto({ 1: 8, 2: 7, 3: 7 }), 'Medida', vendido, 'devolver');
  assert.deepEqual(a.map((x) => [x.varianteId, x.despues]), [[2, 8], [3, 8]]);
});
