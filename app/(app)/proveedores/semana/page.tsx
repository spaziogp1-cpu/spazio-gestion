import type { Metadata } from 'next';
import Link from 'next/link';
import { IconoVolver } from '@/components/iconos';
import { fechaCorta, hoyAR, inicioSemanaProveedor, sumarDiasCorridos } from '@/lib/fechas';
import { plata } from '@/lib/formato';
import { leerSemana } from '@/lib/proveedores/semana';
import { miembroActual } from '@/lib/sesion';
import type { Proveedor } from '@/lib/tipos';
import { PrecioSemana } from './precio';

export const metadata: Metadata = { title: 'Pedido semanal a proveedores' };

export default async function SemanaProveedor({ searchParams }: { searchParams: Promise<{ p?: string; desde?: string }> }) {
  const params = await searchParams;
  const { supabase } = await miembroActual();

  const { data: provs } = await supabase.from('proveedores').select('id, nombre, plazo_dias').eq('activo', true).order('nombre');
  const orden = (n: string) => (n === 'STG' ? 0 : n === 'Vidpro' ? 1 : 2);
  const proveedores = ((provs ?? []) as Proveedor[]).sort((a, b) => orden(a.nombre) - orden(b.nombre) || a.nombre.localeCompare(b.nombre));
  // STG por defecto: es al que se le pide una vez por semana, los viernes.
  const prov = proveedores.find((x) => x.id === params.p) ?? proveedores[0];

  const hoy = hoyAR();
  const fecha = params.desde && /^\d{4}-\d{2}-\d{2}$/.test(params.desde) ? params.desde : hoy;
  const desdeActual = inicioSemanaProveedor(hoy);
  const semana = prov ? await leerSemana(supabase, prov.id, prov.nombre, fecha) : null;
  const href = (cambios: { p?: string; desde?: string }) => {
    const q = new URLSearchParams();
    const p = cambios.p ?? prov?.id;
    const desde = cambios.desde ?? semana?.desde;
    if (p) q.set('p', p);
    if (desde && desde !== desdeActual) q.set('desde', desde);
    return `/proveedores/semana?${q.toString()}`;
  };

  return (
    <>
      <Link href="/proveedores" className="volver">
        <IconoVolver /> Proveedores
      </Link>
      <div className="cabecera">
        <div>
          <h1>Pedido semanal{prov ? ` · ${prov.nombre}` : ''}</h1>
          <p className="sub">Todo lo registrado de sábado a viernes, según la fecha de pedido.</p>
        </div>
        {semana && (
          <div className="acciones" style={{ alignItems: 'center' }}>
            <Link href={href({ desde: sumarDiasCorridos(semana.desde, -7) })} className="btn btn-chico" aria-label="Semana anterior">
              ←
            </Link>
            <strong style={{ minWidth: 150, textAlign: 'center' }}>
              {fechaCorta(semana.desde)} – {fechaCorta(semana.hasta)}
            </strong>
            {semana.desde < desdeActual ? (
              <Link href={href({ desde: sumarDiasCorridos(semana.desde, 7) })} className="btn btn-chico" aria-label="Semana siguiente">
                →
              </Link>
            ) : (
              <span className="btn btn-chico" style={{ visibility: 'hidden' }}>
                →
              </span>
            )}
          </div>
        )}
      </div>

      <div className="filtros">
        {proveedores.map((pr) => (
          <Link key={pr.id} href={href({ p: pr.id })} className="filtro" aria-current={pr.id === prov?.id ? 'true' : undefined}>
            {pr.nombre}
          </Link>
        ))}
      </div>

      {semana && prov && (
        <>
          <div className="resumen-gastos">
            <div className="card card-pad">
              <div className="quiet small">Pedidos</div>
              <div className="saldo-grande num">{semana.pedidos}</div>
              <div className="xs faint">{semana.unidades} unidades</div>
            </div>
            <div className="card card-pad">
              <div className="quiet small">Total de la semana</div>
              <div className="saldo-grande num">{plata(semana.total)}</div>
            </div>
            <div className="card card-pad">
              <div className="quiet small">Sin precio</div>
              <div className="saldo-grande num" style={{ color: semana.sinPrecio > 0 ? 'var(--warn)' : undefined }}>
                {semana.sinPrecio}
              </div>
            </div>
          </div>

          <section className="card" style={{ marginTop: 12 }}>
            <div className="card-titulo">
              <h2>Planilla</h2>
              {semana.filas.length > 0 && (
                <a href={`/proveedores/semana/csv?p=${prov.id}&desde=${semana.desde}`} className="btn btn-chico">
                  Descargar planilla
                </a>
              )}
            </div>
            <div className="seccion" style={{ overflowX: 'auto' }}>
              {semana.filas.length === 0 ? (
                <p className="quiet small">No se registró nada para {prov.nombre} en esta semana.</p>
              ) : (
                <table className="tabla tabla-semana">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th className="der">Cant.</th>
                      <th>Producto</th>
                      <th className="der">Precio</th>
                      <th>Cliente</th>
                      <th>Color del vidrio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {semana.filas.map((f, i) => (
                      <tr key={`${f.ppId}-${i}`} className={f.primera ? 'grupo-inicio' : 'grupo-sigue'}>
                        <td className="small" style={{ whiteSpace: 'nowrap' }}>
                          {f.primera ? fechaCorta(f.fecha) : ''}
                        </td>
                        <td className="der num">{f.cantidad ?? '—'}</td>
                        <td>{f.producto}</td>
                        {f.primera && (
                          <td className="der" rowSpan={f.lineas} style={{ whiteSpace: 'nowrap' }}>
                            <PrecioSemana pedidoId={f.pedidoId} ppId={f.ppId} precio={f.precio} />
                          </td>
                        )}
                        {f.primera && (
                          <td rowSpan={f.lineas}>
                            {f.pedidoId ? (
                              <a href={`/pedidos/${f.pedidoId}`}>
                                {f.cliente} <span className="faint small">#{f.numero}</span>
                              </a>
                            ) : (
                              <span className="chip">Stock</span>
                            )}
                          </td>
                        )}
                        <td>{f.color || <span className="faint">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td style={{ fontWeight: 650 }}>Total</td>
                      <td className="der num" style={{ fontWeight: 650 }}>
                        {semana.unidades}
                      </td>
                      <td />
                      <td className="der num" style={{ fontWeight: 650 }}>
                        {plata(semana.total)}
                      </td>
                      <td colSpan={2} className="small" style={{ color: 'var(--warn)' }}>
                        {semana.sinPrecio > 0 && `${semana.sinPrecio} sin precio`}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          </section>
        </>
      )}
    </>
  );
}
