import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armarFila, demasiadosBorrados, leerFila, reconciliar, type EnApp, type EnHoja } from './huber';
import { grupoDe, resumir, validar, type Datos } from './tipos';

const d = (x: Partial<Datos> = {}): Datos => ({ fecha: '2026-03-02', categoria: 'Flete', proveedor: null, medio: 'Efectivo', monto: 100, descripcion: 'uno', nota: null, ...x });
const app = (id: string, datos: Datos, fila: number | null, x: Partial<EnApp> = {}): EnApp => ({ id, datos, en_planilla: fila ? datos : null, fila, pendiente: !fila, borrado: false, ...x });
const hoja = (...ds: Datos[]): EnHoja[] => ds.map((datos, i) => ({ fila: i + 2, datos }));

test('lee filas de las dos hojas y unifica cuentas', () => {
  assert.deepEqual(leerFila('egreso', [46083, 'Flete', '', 'Nranja x', 55000, ' Pedro ']), d({ medio: 'Naranja X', monto: 55000, descripcion: 'Pedro' }));
  assert.deepEqual(leerFila('ingreso', ['2/3/2026', 'Seña', 'Teo MP', 10.5, 'Ana', 'usd']), d({ categoria: 'Seña', medio: 'MP Teo', monto: 10.5, descripcion: 'Ana', nota: 'usd' }));
  assert.equal(leerFila('egreso', ['', '', '']), null);
});

test('escribe con los nombres de cada hoja y los textos como texto', () => {
  assert.deepEqual(armarFila('egreso', d({ medio: 'MP Teo', descripcion: '=1+1' })), ['2/3/2026', 'Flete', '', 'MP TEO', 100, "'=1+1", '']);
  assert.deepEqual(armarFila('ingreso', d({ medio: 'MP Teo', categoria: 'Seña' })), ['2/3/2026', 'Seña', 'Teo MP', 100, "'uno", '']);
});

test('sin cambios no hace nada', () => {
  const p = reconciliar(hoja(d(), d()), [app('a', d(), 2), app('b', d(), 3)]);
  assert.deepEqual(Object.values(p).flat(), []);
});

test('filas iguales no se confunden: entra solo la que falta', () => {
  const p = reconciliar(hoja(d(), d(), d()), [app('a', d(), 2), app('b', d(), 3)]);
  assert.deepEqual(p.crear.map((x) => x.fila), [4]);
});

test('una fila insertada arriba corre las demás sin duplicar', () => {
  const p = reconciliar(hoja(d({ descripcion: 'nueva', monto: 7 }), d(), d({ descripcion: 'dos', monto: 8 })), [app('a', d(), 2), app('b', d({ descripcion: 'dos', monto: 8 }), 3)]);
  assert.deepEqual(p.crear.map((x) => x.datos.descripcion), ['nueva']);
  assert.deepEqual(p.traer.map((x) => [x.id, x.fila, x.cambio]), [['a', 3, false], ['b', 4, false]]);
  assert.deepEqual(p.quitar, []);
});

test('corrección y borrado hechos en la planilla llegan a la app', () => {
  const p = reconciliar(hoja(d({ monto: 150 })), [app('a', d(), 2), app('b', d({ descripcion: 'dos' }), 3)]);
  assert.equal(p.traer[0].datos.monto, 150);
  assert.deepEqual(p.quitar, ['b']);
});

test('lo cargado, corregido y borrado en la app va a la planilla', () => {
  const p = reconciliar(hoja(d(), d({ descripcion: 'dos' })), [
    app('a', d({ monto: 5 }), 2, { en_planilla: d(), pendiente: true }),
    app('b', d({ descripcion: 'dos' }), 3, { borrado: true, pendiente: true }),
    app('c', d({ descripcion: 'tres' }), null),
  ]);
  assert.deepEqual(p.escribir, [{ id: 'a', fila: 2 }]);
  assert.deepEqual(p.vaciar, [{ id: 'b', fila: 3 }]);
  assert.deepEqual(p.agregar, ['c']);
  assert.deepEqual(p.crear, []);
});

test('si se escribió pero no quedó anotado, no se duplica', () => {
  const p = reconciliar(hoja(d()), [app('c', d(), null)]);
  assert.deepEqual(p.agregar, []);
  assert.deepEqual(p.crear, []);
  assert.equal(p.traer[0].id, 'c');
});

test('freno si desaparecen muchas filas', () => {
  assert.equal(demasiadosBorrados(3, 1000), false);
  assert.equal(demasiadosBorrados(400, 1000), true);
});

test('el resumen deja aparte lo que Huber no cuenta', () => {
  assert.equal(grupoDe('egreso', 'Proveedores en CC'), 'aparte');
  assert.equal(grupoDe('egreso', null), 'aparte');
  const r = resumir([
    { tipo: 'ingreso', categoria: 'Seña', total: 1000 }, { tipo: 'egreso', categoria: 'Flete', total: 100 }, { tipo: 'egreso', categoria: 'Sueldos', total: 200 },
    { tipo: 'egreso', categoria: 'Retiros Teo', total: 50 }, { tipo: 'egreso', categoria: 'Proveedores en CC', total: 9999 },
  ]);
  assert.deepEqual([r.gastos, r.resultado, r.queda, r.aparte], [300, 700, 650, 9999]);
});

test('validación', () => {
  const v = (t: 'ingreso' | 'egreso', x: Record<string, unknown>) => validar(t, x, '2026-12-24');
  assert.ok('datos' in v('egreso', { monto: 10, categoria: 'flete', medio: 'mp luis' }));
  assert.ok('error' in v('egreso', { monto: 0, categoria: 'Flete', medio: 'Efectivo' }));
  assert.ok('error' in v('egreso', { monto: 10, categoria: 'Seña', medio: 'Efectivo' }));
  assert.ok('error' in v('egreso', { monto: 10, categoria: 'Pago a proveedores en CC', medio: 'Efectivo' }));
  assert.ok('error' in v('egreso', { monto: 10, categoria: 'Flete', medio: 'Efectivo', fecha: '2026-12-25' }));
  assert.ok('error' in v('egreso', { monto: 10, categoria: 'Flete', medio: 'Efectivo', fecha: '2026-02-30' }));
  const cc = v('egreso', { monto: 10, categoria: 'Proveedores en CC', proveedor: 'Vidpro' });
  assert.equal('datos' in cc && cc.datos.medio, '-');
});
