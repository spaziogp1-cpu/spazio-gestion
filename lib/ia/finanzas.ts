import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyAR } from '@/lib/fechas';
import { buscarRepetido, sincronizarHuber } from '@/lib/finanzas/sync';
import {
  CATEGORIAS_EGRESO, CATEGORIAS_INGRESO, categoriaCanonica, fechaReal, grupoDe, medioCanonico, medios, PROVEEDORES_CC, resumir,
  SIN_CATEGORIA, validar, type Datos, type FilaMensual, type Tipo,
} from '@/lib/finanzas/tipos';
import { PERMISO_FINANZAS } from './cotizador';
import { ErrorUsuario } from './errores';

// Ingresos y egresos para la IA. Solo las ven quienes están en finanzas_accesos (PERMISO_FINANZAS):
// se usa la clave de servicio, así que el permiso se revisa al listar y al ejecutar cada herramienta.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any, any, any>;
type Ctx = { db: Cliente; yo: { id: string; nombre: string; email: string } };
type Args = Record<string, unknown>;

const CAMPOS = 'id, tipo, fecha, categoria, proveedor, medio, monto, descripcion, nota, pendiente';
const esUuid = (v: unknown) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v ?? ''));
const tipoDe = (v: unknown): Tipo => {
  if (v !== 'ingreso' && v !== 'egreso') throw new ErrorUsuario('El tipo tiene que ser "ingreso" o "egreso"');
  return v;
};
const enHuber = (r: Awaited<ReturnType<typeof sincronizarHuber>>) =>
  r.ok ? 'Escrito en la planilla Huber' : `Guardado en la app. En Huber queda pendiente y se reintenta solo cada 15 minutos (${r.error})`;

const PROPS = {
  tipo: { type: 'string', enum: ['ingreso', 'egreso'] },
  fecha: { type: 'string', description: 'AAAA-MM-DD, la del comprobante. Por defecto hoy' },
  monto: { type: 'number', description: 'En pesos argentinos, sin signo' },
  categoria: { type: 'string', enum: [...CATEGORIAS_INGRESO, ...CATEGORIAS_EGRESO, SIN_CATEGORIA] },
  medio: { type: 'string', enum: [...new Set([...medios('ingreso'), ...medios('egreso')])], description: 'Cuenta de donde salió o a donde entró la plata' },
  proveedor: { type: 'string', enum: PROVEEDORES_CC, description: 'Obligatorio en las categorías de cuenta corriente' },
  descripcion: { type: 'string', description: 'Ingresos: nombre del cliente. Egresos: a quién o por qué' },
  nota: { type: 'string' },
};

const { tipo: _tipo, ...SIN_TIPO } = PROPS;

async function movimiento(db: Cliente, id: unknown) {
  if (!esUuid(id)) throw new ErrorUsuario('Falta el id del movimiento (sale de finanzas_buscar)');
  const { data } = await db.from('finanzas_movimientos').select(CAMPOS).eq('id', id).is('borrado_en', null).maybeSingle();
  if (!data) throw new ErrorUsuario('No existe ese movimiento');
  return data as unknown as Datos & { id: string; tipo: Tipo };
}

const base = { permiso: PERMISO_FINANZAS };
export const HERRAMIENTAS_FINANZAS = [
  {
    ...base,
    name: 'finanzas_registrar',
    title: 'Anotar ingresos o egresos',
    description:
      'Anota uno o varios ingresos o egresos del negocio (también leídos de una foto o PDF de un comprobante) y los escribe en la planilla Huber. ANTES de llamarla mostrale a la persona el resumen (tipo, fecha, monto, categoría, cuenta, descripción) y esperá que confirme. ' +
      `Categorías de ingreso: ${CATEGORIAS_INGRESO.join(', ')}. Categorías de egreso: ${CATEGORIAS_EGRESO.join(', ')}. ` +
      '"Pago a proveedores en CC" = plata que se le paga a un proveedor con cuenta corriente. "Proveedores en CC" = mercadería recibida que se anota como deuda: no es plata que sale. ' +
      `"${SIN_CATEGORIA}" es solo para lo que no es gasto ni ingreso, como cambio de efectivo o compra de dólares. ` +
      'Si ya hay uno igual (mismo monto, con un día de diferencia como mucho) no guarda nada y avisa: preguntá antes de repetir con permitir_repetidos. No registra el pago en el pedido del cliente: para eso está registrar_pago.',
    soloLectura: false,
    inputSchema: {
      type: 'object' as const,
      properties: {
        movimientos: { type: 'array', items: { type: 'object', properties: PROPS, required: ['tipo', 'monto', 'categoria'] } },
        permitir_repetidos: { type: 'boolean', description: 'true solo si la persona confirmó que no es un repetido' },
      },
      required: ['movimientos'],
    },
    async ejecutar({ db, yo }: Ctx, a: Args) {
      const lista = Array.isArray(a.movimientos) ? (a.movimientos as Args[]) : [];
      if (!lista.length) throw new ErrorUsuario('Falta al menos un movimiento');
      if (lista.length > 50) throw new ErrorUsuario('Hasta 50 movimientos por vez');
      // Primero se revisan todos: o se guardan todos o ninguno.
      const listos = lista.map((x, i) => {
        const tipo = tipoDe(x?.tipo);
        const v = validar(tipo, x, hoyAR());
        if ('error' in v) throw new ErrorUsuario(`Movimiento ${i + 1}: ${v.error} No se guardó ninguno.`);
        return { tipo, datos: v.datos };
      });
      if (a.permitir_repetidos !== true) {
        const rep = (await Promise.all(listos.map((l) => buscarRepetido(db, l.tipo, l.datos)))).flatMap((r, i) => (r ? [{ movimiento: i + 1, ya_estaba: r }] : []));
        if (rep.length) return { ok: false, guardados: 0, posibles_repetidos: rep, que_hacer: 'Preguntale a la persona si es el mismo. Si no lo es, repetí con permitir_repetidos: true.' };
      }
      const { data, error } = await db.from('finanzas_movimientos')
        .insert(listos.map((l) => ({ tipo: l.tipo, ...l.datos, origen: 'claude', creado_por: yo.id }))).select('id, tipo, fecha, monto, categoria, medio, descripcion');
      if (error) throw new Error(error.message);
      return { ok: true, guardados: data, huber: enHuber(await sincronizarHuber(db, true)) };
    },
  },
  {
    ...base,
    name: 'finanzas_buscar',
    title: 'Buscar ingresos y egresos',
    description: 'Lista movimientos entre dos fechas, con filtros. Devuelve el id de cada uno (para corregir o borrar) y los totales de todo lo encontrado.',
    soloLectura: true,
    inputSchema: {
      type: 'object' as const,
      properties: {
        desde: { type: 'string', description: 'AAAA-MM-DD' }, hasta: { type: 'string', description: 'AAAA-MM-DD' },
        tipo: PROPS.tipo, categoria: PROPS.categoria, medio: PROPS.medio, proveedor: PROPS.proveedor,
        texto: { type: 'string', description: 'Busca en la descripción y la nota' },
      },
      required: ['desde', 'hasta'],
    },
    async ejecutar({ db }: Ctx, a: Args) {
      const desde = String(a.desde ?? '');
      const hasta = String(a.hasta ?? '');
      if (!fechaReal(desde) || !fechaReal(hasta)) throw new ErrorUsuario('Las fechas tienen que ser AAAA-MM-DD');
      const tipo = a.tipo ? tipoDe(a.tipo) : null;
      const texto = String(a.texto ?? '').replace(/[,()%*"\\]/g, ' ').trim();
      const filas: (Datos & { id: string; tipo: Tipo })[] = [];
      for (let i = 0; ; i += 1000) {
        let q = db.from('finanzas_movimientos').select(CAMPOS).is('borrado_en', null).gte('fecha', desde).lte('fecha', hasta);
        if (tipo) q = q.eq('tipo', tipo);
        if (a.categoria) q = a.categoria === SIN_CATEGORIA ? q.is('categoria', null) : q.eq('categoria', categoriaCanonica(tipo ?? 'egreso', String(a.categoria)));
        if (a.medio) q = q.eq('medio', medioCanonico(String(a.medio)));
        if (a.proveedor) q = q.eq('proveedor', String(a.proveedor));
        if (texto) q = q.or(`descripcion.ilike.%${texto}%,nota.ilike.%${texto}%`);
        const { data, error } = await q.order('fecha', { ascending: false }).order('id').range(i, i + 999);
        if (error) throw new Error(error.message);
        filas.push(...(data as unknown as typeof filas));
        if ((data?.length ?? 0) < 1000) break;
      }
      const suma = (t: Tipo) => filas.filter((f) => f.tipo === t).reduce((s, f) => s + Number(f.monto ?? 0), 0);
      return {
        cantidad: filas.length, total_ingresos: suma('ingreso'), total_egresos: suma('egreso'),
        ...(filas.length > 200 ? { aviso: 'Se muestran los 200 más nuevos; los totales son de todos.' } : {}),
        movimientos: filas.slice(0, 200),
      };
    },
  },
  {
    ...base,
    name: 'finanzas_resumen',
    title: 'Resumen de ingresos y egresos',
    description: 'Resultado de un mes: ingresos, gastos variables y fijos, resultado, retiros y total por categoría, con las mismas cuentas que "EERR Financiero" de Huber, más las ventas del mes cargadas en la app.',
    soloLectura: true,
    inputSchema: { type: 'object' as const, properties: { mes: { type: 'string', description: 'AAAA-MM, por defecto el actual' } } },
    async ejecutar({ db }: Ctx, a: Args) {
      const mes = a.mes ? String(a.mes) : hoyAR().slice(0, 7);
      if (!fechaReal(`${mes}-01`)) throw new ErrorUsuario('El mes tiene que ser AAAA-MM');
      const [m, v] = await Promise.all([
        db.from('finanzas_mensual').select('*').eq('mes', mes),
        db.from('pedidos').select('total').neq('etapa', 'cancelado').gte('fecha_venta', `${mes}-01`).lte('fecha_venta', ultimoDia(mes)),
      ]);
      if (m.error) throw new Error(m.error.message);
      const filas = m.data as FilaMensual[];
      return {
        mes,
        ...resumir(filas),
        aclaracion: '"aparte" no entra en el resultado: mercadería recibida en cuenta corriente, retiro de ahorro y lo que no tiene categoría.',
        ventas_en_la_app: { cantidad: v.data?.length ?? 0, total: (v.data ?? []).reduce((s: number, x: { total: number }) => s + Number(x.total), 0) },
        por_categoria: filas.map((f) => ({ tipo: f.tipo, categoria: f.categoria ?? SIN_CATEGORIA, grupo: grupoDe(f.tipo, f.categoria), total: Number(f.total), cantidad: f.cantidad })).sort((x, y) => y.total - x.total),
      };
    },
  },
  {
    ...base,
    name: 'finanzas_editar',
    title: 'Corregir un ingreso o egreso',
    description: 'Cambia datos de un movimiento (también en Huber). Pasar el id y solo lo que cambia. Mostrá antes qué va a cambiar y esperá la confirmación.',
    soloLectura: false,
    inputSchema: { type: 'object' as const, properties: { id: { type: 'string' }, ...SIN_TIPO }, required: ['id'] },
    async ejecutar({ db, yo }: Ctx, a: Args) {
      const m = await movimiento(db, a.id);
      const junto: Args = { ...m, categoria: m.categoria ?? SIN_CATEGORIA, monto: m.monto == null ? null : Number(m.monto) };
      for (const k of ['fecha', 'monto', 'categoria', 'medio', 'proveedor', 'descripcion', 'nota']) if (a[k] !== undefined) junto[k] = a[k];
      if (!junto.fecha) throw new ErrorUsuario('Ese movimiento no tiene fecha: pasala también');
      const v = validar(m.tipo, junto, hoyAR());
      if ('error' in v) throw new ErrorUsuario(v.error);
      const { error } = await db.from('finanzas_movimientos').update({ ...v.datos, pendiente: true, actualizado_por: yo.id }).eq('id', m.id);
      if (error) throw new Error(error.message);
      return { ok: true, antes: m, ahora: v.datos, huber: enHuber(await sincronizarHuber(db, true)) };
    },
  },
  {
    ...base,
    name: 'finanzas_borrar',
    title: 'Borrar un ingreso o egreso',
    description: 'Borra un movimiento de la app y vacía su fila en Huber. Mostrale a la persona cuál es y esperá que confirme antes de llamarla.',
    soloLectura: false,
    inputSchema: { type: 'object' as const, properties: { id: { type: 'string' } }, required: ['id'] },
    async ejecutar({ db, yo }: Ctx, a: Args) {
      const m = await movimiento(db, a.id);
      const { error } = await db.from('finanzas_movimientos').update({ borrado_en: new Date().toISOString(), pendiente: true, actualizado_por: yo.id }).eq('id', m.id);
      if (error) throw new Error(error.message);
      return { ok: true, borrado: m, huber: enHuber(await sincronizarHuber(db, true)) };
    },
  },
];

const ultimoDia = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
