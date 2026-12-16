import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { IconoVolver } from '@/components/iconos';
import { fechaCorta } from '@/lib/fechas';
import { plata } from '@/lib/formato';
import { miembroActual } from '@/lib/sesion';
import type { PagoProveedor, PedidoProveedor } from '@/lib/tipos';
import { FilaProveedor } from '../../pedidos/[id]/proveedores-pedido';
import { BorrarPagoProveedor, FormPagoProveedor } from './partes';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { supabase } = await miembroActual();
  const { data } = await supabase.from('proveedores').select('nombre').eq('id', id).maybeSingle();
  return { title: data ? `Cuenta ${data.nombre}` : 'Proveedor' };
}

type Movimiento =
  | { tipo: 'pedido'; fecha: string; orden: string; pp: PedidoProveedor }
  | { tipo: 'pago'; fecha: string; orden: string; pago: PagoProveedor };

export default async function CuentaProveedor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await miembroActual();

  const [provR, ppR, pagosR] = await Promise.all([
    supabase.from('proveedores').select('id, nombre, que_provee, telefono, contacto').eq('id', id).maybeSingle(),
    supabase.from('proveedor_pendientes').select('*').eq('proveedor_id', id).neq('estado', 'cancelado').order('fecha_pedido'),
    supabase.from('pagos_proveedor').select('*').eq('proveedor_id', id).order('fecha'),
  ]);
  if (!provR.data) notFound();
  const prov = provR.data as { id: string; nombre: string; que_provee: string | null; telefono: string | null; contacto: string | null };
  const pedidos = (ppR.data ?? []) as PedidoProveedor[];
  const pagos = (pagosR.data ?? []) as PagoProveedor[];
  const faltaMigracion = !!pagosR.error;

  const totalPedido = pedidos.reduce((s, x) => s + Number(x.monto ?? 0), 0);
  const totalPagado = pagos.reduce((s, x) => s + Number(x.monto), 0);
  const saldo = totalPedido - totalPagado;
  const sinPrecio = pedidos.filter((x) => x.monto == null);

  // Movimientos en orden, con el saldo acumulado; se muestran del más nuevo al más viejo.
  const movs: Movimiento[] = [
    ...pedidos.map((pp) => ({ tipo: 'pedido' as const, fecha: pp.fecha_pedido, orden: pp.id, pp })),
    ...pagos.map((pago) => ({ tipo: 'pago' as const, fecha: pago.fecha, orden: pago.creado_en, pago })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden.localeCompare(b.orden));
  let acumulado = 0;
  const conSaldo = movs.map((m) => {
    acumulado += m.tipo === 'pedido' ? Number(m.pp.monto ?? 0) : -Number(m.pago.monto);
    return { m, saldo: acumulado };
  });
  conSaldo.reverse();

  return (
    <>
      <Link href="/proveedores" className="volver">
        <IconoVolver /> Proveedores
      </Link>
      <div className="cabecera">
        <div>
          <h1>Cuenta corriente · {prov.nombre}</h1>
          <p className="sub">
            {[prov.que_provee, prov.contacto, prov.telefono].filter(Boolean).join(' · ') || 'Todo lo que se le pidió y lo que se le pagó'}
          </p>
        </div>
      </div>

      {faltaMigracion && (
        <p className="aviso" style={{ background: 'var(--warn-soft)', color: 'var(--warn)', marginBottom: 12 }}>
          Para registrar pagos falta correr la migración 0033 en Supabase.
        </p>
      )}

      <div className="resumen-gastos">
        <div className="card card-pad">
          <div className="quiet small">Pedido (con costo)</div>
          <div className="saldo-grande num">{plata(totalPedido)}</div>
        </div>
        <div className="card card-pad">
          <div className="quiet small">Pagado</div>
          <div className="saldo-grande num">{plata(totalPagado)}</div>
        </div>
        <div className="card card-pad">
          <div className="quiet small">{saldo >= 0 ? 'Le debemos' : 'A favor nuestro'}</div>
          <div className="saldo-grande num" style={{ color: saldo > 0 ? 'var(--danger)' : saldo < 0 ? 'var(--ok)' : undefined }}>
            {plata(Math.abs(saldo))}
          </div>
        </div>
      </div>

      {sinPrecio.length > 0 && (
        <p className="aviso" style={{ background: 'var(--warn-soft)', color: 'var(--warn)', margin: '12px 0' }}>
          {sinPrecio.length === 1 ? '1 pedido no tiene' : `${sinPrecio.length} pedidos no tienen`} costo cargado, así que no suman a la
          cuenta. Cargalos abajo con “+ costo”.
        </p>
      )}

      <div className="grid-ficha" style={{ marginTop: 12 }}>
        <div className="col">
          <section className="card">
            <div className="card-titulo">
              <h2>Movimientos</h2>
              <span className="quiet small">{movs.length}</span>
            </div>
            <div className="seccion">
              {movs.length === 0 ? (
                <p className="quiet small">Todavía no hay pedidos ni pagos con {prov.nombre}.</p>
              ) : (
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Detalle</th>
                      <th className="der">Debe</th>
                      <th className="der">Pago</th>
                      <th className="der">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conSaldo.map(({ m, saldo: s }) =>
                      m.tipo === 'pedido' ? (
                        <tr key={`p-${m.pp.id}`}>
                          <td className="small" style={{ whiteSpace: 'nowrap' }}>
                            {fechaCorta(m.fecha)}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>
                              {m.pp.es_stock ? (
                                <span className="chip">Stock</span>
                              ) : (
                                <a href={`/pedidos/${m.pp.pedido_id}`}>
                                  #{m.pp.pedido_numero} {m.pp.cliente_nombre}
                                </a>
                              )}
                            </div>
                            {[m.pp.cantidad, m.pp.detalle].filter(Boolean).length > 0 && (
                              <div className="small quiet">{[m.pp.cantidad, m.pp.detalle].filter(Boolean).join(' · ')}</div>
                            )}
                          </td>
                          <td className="der num">{m.pp.monto != null ? plata(m.pp.monto) : <span style={{ color: 'var(--warn)' }}>sin costo</span>}</td>
                          <td />
                          <td className="der num quiet">{plata(s)}</td>
                        </tr>
                      ) : (
                        <tr key={`g-${m.pago.id}`}>
                          <td className="small" style={{ whiteSpace: 'nowrap' }}>
                            {fechaCorta(m.fecha)}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--ok)' }}>Pago{m.pago.medio ? ` · ${m.pago.medio}` : ''}</div>
                            {m.pago.nota && <div className="small quiet">{m.pago.nota}</div>}
                          </td>
                          <td />
                          <td className="der num" style={{ color: 'var(--ok)', whiteSpace: 'nowrap' }}>
                            −{plata(m.pago.monto)} <BorrarPagoProveedor id={m.pago.id} />
                          </td>
                          <td className="der num quiet">{plata(s)}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>

        <div className="col">
          <section className="card card-pad">
            <FormPagoProveedor proveedorId={prov.id} nombre={prov.nombre} saldo={saldo} />
          </section>

          {sinPrecio.length > 0 && (
            <section className="card">
              <div className="card-titulo">
                <h2>Sin costo cargado</h2>
                <span className="quiet small">{sinPrecio.length}</span>
              </div>
              <div className="seccion">
                {sinPrecio
                  .slice()
                  .reverse()
                  .map((pp) => (
                    <FilaProveedor key={pp.id} pp={pp} conPedido />
                  ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
