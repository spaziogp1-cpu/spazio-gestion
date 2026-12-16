import type { Metadata } from 'next';
import Link from 'next/link';
import { leerReglaPlazo } from '@/lib/parametros';
import { miembroActual } from '@/lib/sesion';
import { plata } from '@/lib/formato';
import type { CuentaProveedor, PedidoProveedor, Proveedor } from '@/lib/tipos';
import { FilaProveedor } from '../pedidos/[id]/proveedores-pedido';
import NuevoStock from './nuevo-stock';

export const metadata: Metadata = { title: 'Proveedores' };

type Params = { ver?: string; p?: string; tipo?: string };

export default async function ProveedoresPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const recibidos = params.ver === 'recibidos';
  const tipo = params.tipo === 'stock' || params.tipo === 'clientes' ? params.tipo : null;
  const { supabase } = await miembroActual();

  let consulta = supabase.from('proveedor_pendientes').select('*');
  consulta = recibidos
    ? consulta.eq('estado', 'recibido').order('fecha_recepcion', { ascending: false }).limit(50)
    : consulta.eq('estado', 'pedido').order('fecha_esperada', { ascending: true, nullsFirst: false }).limit(300);
  if (params.p) consulta = consulta.eq('proveedor_id', params.p);
  if (tipo === 'stock') consulta = consulta.is('pedido_id', null);
  if (tipo === 'clientes') consulta = consulta.not('pedido_id', 'is', null);

  const [{ data: provs }, { data }, plazo, { data: cuentasData }] = await Promise.all([
    supabase.from('proveedores').select('id, nombre, plazo_dias').eq('activo', true).order('nombre'),
    consulta,
    leerReglaPlazo(supabase),
    // Cuentas corrientes (migración 0033); sin la migración no se muestran.
    supabase.from('proveedores_cuentas').select('*'),
  ]);
  const ordenProv = (n: string) => (n === 'Vidpro' ? 0 : n === 'STG' ? 1 : 2);
  const cuentas = ((cuentasData ?? []) as CuentaProveedor[])
    .filter((c) => c.activo || c.cantidad_pedidos > 0 || Number(c.saldo) !== 0)
    .sort((a, b) => ordenProv(a.nombre) - ordenProv(b.nombre) || Number(b.saldo) - Number(a.saldo) || a.nombre.localeCompare(b.nombre));
  const deudaTotal = cuentas.reduce((s, c) => s + Math.max(0, Number(c.saldo)), 0);
  const lista = (data ?? []) as PedidoProveedor[];
  // Vidpro y STG primero, después el resto por nombre.
  const proveedores = ((provs ?? []) as Proveedor[]).sort((a, b) => {
    const orden = (n: string) => (n === 'Vidpro' ? 0 : n === 'STG' ? 1 : 2);
    return orden(a.nombre) - orden(b.nombre) || a.nombre.localeCompare(b.nombre);
  });
  const demorados = lista.filter((x) => x.demorado).length;

  const href = (cambios: Partial<Record<keyof Params, string | null>>) => {
    const q = new URLSearchParams();
    const final = { ...params, ...cambios };
    (Object.keys(final) as (keyof Params)[]).forEach((k) => {
      const v = final[k];
      if (v) q.set(k, v);
    });
    const s = q.toString();
    return s ? `/proveedores?${s}` : '/proveedores';
  };

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Proveedores</h1>
          <p className="sub">
            {recibidos ? 'Lo último que llegó' : `${lista.length} pedidos esperando`}
            {!recibidos && demorados > 0 && <span style={{ color: 'var(--danger)', fontWeight: 600 }}> · {demorados} demorados</span>}
          </p>
        </div>
        <div className="acciones">
          <Link href="/proveedores/semana" className="btn btn-primario">
            Pedido semanal
          </Link>
          <Link href="/proveedores/reporte" className="btn">
            Reporte de gastos
          </Link>
        </div>
      </div>

      {cuentas.length > 0 && (
        <>
          <div className="acciones" style={{ justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
            <h2>Cuentas corrientes</h2>
            {deudaTotal > 0 && (
              <span className="small quiet">
                Les debemos <strong className="num">{plata(deudaTotal)}</strong>
              </span>
            )}
          </div>
          <div className="cuentas">
            {cuentas.map((c) => (
              <Link key={c.proveedor_id} href={`/proveedores/${c.proveedor_id}`} className="card cuenta">
                <div style={{ fontWeight: 650 }}>{c.nombre}</div>
                <div className="xs faint">{c.que_provee ?? `${c.cantidad_pedidos} pedidos`}</div>
                <div
                  className="cuenta-saldo num"
                  style={{ color: Number(c.saldo) > 0 ? 'var(--danger)' : Number(c.saldo) < 0 ? 'var(--ok)' : 'var(--ink-3)' }}
                >
                  {plata(Math.abs(Number(c.saldo)))}
                </div>
                <div className="xs quiet">
                  {Number(c.saldo) > 0 ? 'Le debemos' : Number(c.saldo) < 0 ? 'A favor nuestro' : 'Al día'}
                  {c.sin_precio > 0 && <span style={{ color: 'var(--warn)' }}> · {c.sin_precio} sin costo</span>}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      <NuevoStock proveedores={proveedores} feriados={plazo.feriados} />

      <div className="filtros">
        <Link href={href({ ver: null })} className="filtro" aria-current={!recibidos ? 'true' : undefined}>
          Esperando
        </Link>
        <Link href={href({ ver: 'recibidos' })} className="filtro" aria-current={recibidos ? 'true' : undefined}>
          Recibidos
        </Link>
        <span style={{ width: 8, flexShrink: 0 }} />
        <Link href={href({ tipo: null })} className="filtro" aria-current={!tipo ? 'true' : undefined}>
          Todo
        </Link>
        <Link href={href({ tipo: 'clientes' })} className="filtro" aria-current={tipo === 'clientes' ? 'true' : undefined}>
          Para clientes
        </Link>
        <Link href={href({ tipo: 'stock' })} className="filtro" aria-current={tipo === 'stock' ? 'true' : undefined}>
          Stock
        </Link>
      </div>
      <div className="filtros">
        <Link href={href({ p: null })} className="filtro" aria-current={!params.p ? 'true' : undefined}>
          Todos los proveedores
        </Link>
        {proveedores.map((pr) => (
          <Link key={pr.id} href={href({ p: pr.id })} className="filtro" aria-current={params.p === pr.id ? 'true' : undefined}>
            {pr.nombre}
          </Link>
        ))}
      </div>

      <div className="card">
        <div className="seccion">
          {lista.length === 0 ? (
            <div className="vacio">
              {recibidos ? 'Todavía no se marcó nada como recibido.' : 'No hay nada pendiente con estos filtros.'}
              <div className="small faint" style={{ marginTop: 6 }}>
                Los pedidos para clientes se registran desde la ficha de cada pedido; los de stock, con el botón de arriba.
              </div>
            </div>
          ) : (
            lista.map((pp) => <FilaProveedor key={pp.id} pp={pp} conPedido />)
          )}
        </div>
      </div>
    </>
  );
}
