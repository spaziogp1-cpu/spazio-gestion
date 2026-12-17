import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PUNTOS_CONTROL,
  PUNTOS_EMBALAJE,
  entraEnBandeja,
  estadoAlRevisar,
  estadoPedido,
  faltaParaAprobar,
  faltaParaEmbalar,
  limpiarChecks,
  limpiarChecksEmbalaje,
  pasaAEmbalada,
  todoBien,
  type Checks,
} from './embalaje';

const todoOk = (): Checks => Object.fromEntries(PUNTOS_CONTROL.map((p) => [p.id, 'ok'])) as Checks;
const embalajeCompleto = () => Object.fromEntries(PUNTOS_EMBALAJE.map((p) => [p.id, true]));

test('limpia lo que llega del formulario', () => {
  assert.deepEqual(limpiarChecks({ vidrio: 'ok', estabilidad: 'falla', inventado: 'ok', armado: 'quizas' }), { vidrio: 'ok', estabilidad: 'falla' });
  assert.deepEqual(limpiarChecks(null), {});
  assert.deepEqual(limpiarChecksEmbalaje({ caja: true, rotulo: 'si', otro: true }), { caja: true });
});

test('una mesa se aprueba solo con todo bien y sin fallas abiertas', () => {
  assert.equal(todoBien(todoOk()), true);
  assert.deepEqual(faltaParaAprobar(todoOk(), 0), []);
  assert.equal(faltaParaAprobar(todoOk(), 1).length, 1);
  const { vidrio: _v, ...sinVidrio } = todoOk();
  assert.match(faltaParaAprobar(sinVidrio, 0)[0], /vidrio/);
  assert.match(faltaParaAprobar({ ...todoOk(), estabilidad: 'falla' }, 0)[0], /estabilidad/);
});

test('estado mientras se revisa', () => {
  assert.equal(estadoAlRevisar({}, 0), 'pendiente');
  assert.equal(estadoAlRevisar({ armado: 'ok' }, 0), 'en_revision');
  assert.equal(estadoAlRevisar({ armado: 'falla' }, 0), 'con_falla');
  assert.equal(estadoAlRevisar(todoOk(), 1), 'con_falla');
});

test('para embalar hace falta la mesa aprobada y todo tildado', () => {
  assert.deepEqual(faltaParaEmbalar('aprobada', embalajeCompleto(), 0), []);
  assert.equal(faltaParaEmbalar('en_revision', embalajeCompleto(), 0).length, 1);
  assert.equal(faltaParaEmbalar('aprobada', { caja: true }, 0).length, 1);
  assert.equal(faltaParaEmbalar('aprobada', embalajeCompleto(), 2).length, 1);
});

test('estado del pedido', () => {
  assert.equal(estadoPedido({ unidades: 2, aprobadas: 0, embaladas: 0, en_curso: 0, fallas_abiertas: 0 }), 'sin_empezar');
  assert.equal(estadoPedido({ unidades: 2, aprobadas: 1, embaladas: 0, en_curso: 0, fallas_abiertas: 0 }), 'en_proceso');
  assert.equal(estadoPedido({ unidades: 2, aprobadas: 2, embaladas: 2, en_curso: 0, fallas_abiertas: 0 }), 'embalado');
  assert.equal(estadoPedido({ unidades: 2, aprobadas: 2, embaladas: 2, en_curso: 0, fallas_abiertas: 1 }), 'con_fallas');
  assert.equal(estadoPedido({ unidades: 0, aprobadas: 0, embaladas: 0, en_curso: 0, fallas_abiertas: 0 }), 'sin_empezar');
});

test('el pedido pasa a Embalada solo desde etapas anteriores', () => {
  const listo = { unidades: 3, embaladas: 3, fallas_abiertas: 0 };
  assert.equal(pasaAEmbalada('lista', listo), true);
  assert.equal(pasaAEmbalada('en_fabricacion', listo), true);
  assert.equal(pasaAEmbalada('envio_coordinado', listo), false);
  assert.equal(pasaAEmbalada('embalada', listo), false);
  assert.equal(pasaAEmbalada('lista', { ...listo, embaladas: 2 }), false);
  assert.equal(pasaAEmbalada('lista', { ...listo, fallas_abiertas: 1 }), false);
});

test('bandeja: en fabricación, fabricadas y embaladas', () => {
  assert.equal(entraEnBandeja({ etapa: 'lista' }), true);
  assert.equal(entraEnBandeja({ etapa: 'embalada' }), true);
  assert.equal(entraEnBandeja({ etapa: 'en_fabricacion' }), true);
  assert.equal(entraEnBandeja({ etapa: 'senado' }), false);
  assert.equal(entraEnBandeja({ etapa: 'envio_coordinado' }), false);
});

test('buscador de la bandeja', async () => {
  const { coincideBusqueda } = await import('./embalaje');
  const t = '#542 Martina López mesa ratona lucero 160 x 90 gris 10mm Palermo';
  assert.equal(coincideBusqueda(t, ''), true);
  assert.equal(coincideBusqueda(t, '542'), true);
  assert.equal(coincideBusqueda(t, '#542'), true);
  assert.equal(coincideBusqueda(t, '42'), false);
  assert.equal(coincideBusqueda(t, 'lopez'), true);
  assert.equal(coincideBusqueda(t, 'LUCERO gris'), true);
  assert.equal(coincideBusqueda(t, '160x90'), true);
  assert.equal(coincideBusqueda(t, '160 X 90'), true);
  assert.equal(coincideBusqueda(t, '160'), true);
  assert.equal(coincideBusqueda(t, 'lucero bronce'), false);
});
