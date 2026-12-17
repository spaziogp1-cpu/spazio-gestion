import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { IconoVolver } from '@/components/iconos';
import { ChipEtapa } from '@/components/pedido-fila';
import { ENVIOS, nombreDe } from '@/lib/constantes';
import { CATEGORIAS_FALLA, GRAVEDADES, NOMBRE_ESTADO_PEDIDO, estadoPedido, type EstadoPedidoControl } from '@/lib/embalaje';
import { fechaCorta, fechaHora } from '@/lib/fechas';
import { miembroActual } from '@/lib/sesion';
import type { EmbalajeResumen, FallaCalidad, PedidoResumen } from '@/lib/tipos';

export const metadata: Metadata = { title: 'Control antes de entregar' };

// Estado real de cada pedido antes de entregarlo: controles hechos, observaciones y fallas pendientes.
export default async function ControlAdministracion() {
  const { miembro, supabase } = await miembroActual();
  if (miembro.rol === 'embalaje') redirect('/embalaje');

  const { data } = await supabase
    .from('pedidos_resumen')
    .select('*')
    .in('etapa', ['en_fabricacion', 'lista', 'embalada', 'envio_coordinado'])
    .order('fecha_limite', { ascending: true })
    .limit(500);
  const todos = (data ?? []) as PedidoResumen[];
  const ids = todos.map((p) => p.id);

  const [resumenR, fallasR, obsR, equipoR] = ids.length
    ? await Promise.all([
        supabase.from('embalaje_resumen').select('*').in('pedido_id', ids),
        supabase.from('fallas_calidad').select('*').in('pedido_id', ids).eq('estado', 'abierta').order('creado_en', { ascending: false }),
        supabase.from('controles_calidad').select('pedido_id, observaciones, actualizado_en').in('pedido_id', ids).not('observaciones', 'is', null),
        supabase.from('equipo').select('id, nombre'),
      ])
    : [{ data: [], error: null }, { data: [] }, { data: [] }, { data: [] }];
  const sinMigracion = Boolean(resumenR.error);
  const resumen = new Map(((resumenR.data ?? []) as EmbalajeResumen[]).map((r) => [r.pedido_id, r]));
  const fallas = (fallasR.data ?? []) as FallaCalidad[];
  const nombres = new Map(((equipoR.data ?? []) as { id: string; nombre: string }[]).map((m) => [m.id, m.nombre]));
  const observaciones = new Map<string, string[]>();
  for (const o of (obsR.data ?? []) as { pedido_id: string; observaciones: string }[]) {
    observaciones.set(o.pedido_id, [...(observaciones.get(o.pedido_id) ?? []), o.observaciones]);
  }

  // En fabricación solo aparecen si ya empezaron el control.
  const filas = todos
    .map((p) => {
      const r = resumen.get(p.id);
      const estado: EstadoPedidoControl = r ? estadoPedido(r) : 'sin_empezar';
      return { p, r, estado };
    })
    .filter(({ p, r }) => p.etapa !== 'en_fabricacion' || (r && (r.aprobadas + r.en_curso + r.fallas_total > 0)))
    .sort((a, b) => (a.p.fecha_entrega_programada ?? a.p.fecha_limite).localeCompare(b.p.fecha_entrega_programada ?? b.p.fecha_limite));

  // Lo que hay que mirar primero: coordinados que no están listos para salir.
  const alertas = filas.filter(({ p, estado }) => p.etapa === 'envio_coordinado' && estado !== 'embalado');
  const cuenta = (e: EstadoPedidoControl) => filas.filter((f) => f.estado === e).length;

  return (
    <>
      <Link href="/embalaje" className="volver">
        <IconoVolver /> Embalaje
      </Link>
      <div className="cabecera">
        <div>
          <h1>Control antes de entregar</h1>
          <p className="sub">Estado real de cada pedido: mesas revisadas y embaladas, observaciones y fallas pendientes.</p>
        </div>
      </div>

      {sinMigracion && (
        <p className="aviso aviso-mal" style={{ marginBottom: 12 }}>
          Falta correr la migración 0034_embalaje_calidad.sql en Supabase.
        </p>
      )}

      <div className="emb-totales">
        {(['sin_empezar', 'en_proceso', 'con_fallas', 'embalado'] as const).map((e) => (
          <div key={e} className="card card-pad">
            <div className="small quiet">{NOMBRE_ESTADO_PEDIDO[e]}</div>
            <div className="emb-total-n num">{cuenta(e)}</div>
          </div>
        ))}
      </div>

      {alertas.length > 0 && (
        <div className="aviso aviso-mal" style={{ margin: '12px 0' }}>
          {alertas.length === 1 ? 'Hay 1 pedido coordinado' : `Hay ${alertas.length} pedidos coordinados`} para entregar sin terminar el control:{' '}
          {alertas.map(({ p }, i) => (
            <span key={p.id}>
              {i > 0 && ', '}
              <Link href={`/embalaje/${p.id}`} style={{ textDecoration: 'underline' }}>
                #{p.numero} {p.cliente_nombre}
              </Link>
            </span>
          ))}
        </div>
      )}

      <section className="card" style={{ marginTop: 12 }}>
        <div className="card-titulo">
          <h2>Fallas pendientes</h2>
          <span className="quiet small">{fallas.length}</span>
        </div>
        <div className="seccion">
          {fallas.length === 0 ? (
            <p className="quiet small">No hay fallas sin resolver.</p>
          ) : (
            <ul className="lista emb-fallas">
              {fallas.map((f) => {
                const p = todos.find((x) => x.id === f.pedido_id);
                return (
                  <li key={f.id} className={`emb-falla emb-falla-abierta emb-gravedad-${f.gravedad}`}>
                    <div className="acciones" style={{ justifyContent: 'space-between' }}>
                      <Link href={`/embalaje/${f.pedido_id}`}>
                        <strong>
                          #{p?.numero} {p?.cliente_nombre}
                        </strong>
                      </Link>
                      <span className="chip chip-atrasado">
                        {CATEGORIAS_FALLA.find((c) => c.id === f.categoria)?.nombre ?? f.categoria} · {GRAVEDADES.find((g) => g.id === f.gravedad)?.nombre}
                      </span>
                    </div>
                    <p className="small" style={{ margin: '4px 0 0' }}>{f.descripcion}</p>
                    <p className="xs faint" style={{ margin: '2px 0 0' }}>
                      {f.reportada_por ? `${nombres.get(f.reportada_por) ?? '—'} · ` : ''}
                      {fechaHora(f.creado_en)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <section className="card" style={{ marginTop: 12 }}>
        <div className="card-titulo">
          <h2>Pedidos</h2>
          <span className="quiet small">{filas.length}</span>
        </div>
        {filas.length === 0 ? (
          <div className="vacio">No hay pedidos fabricados, embalados ni coordinados.</div>
        ) : (
          <ul className="lista">
            {filas.map(({ p, r, estado }) => (
              <li key={p.id} className="emb-admin-fila">
                <Link href={`/embalaje/${p.id}`} className="emb-admin-link">
                  <div className="acciones" style={{ justifyContent: 'space-between' }}>
                    <span>
                      <span className="mono faint">#{p.numero}</span> <strong>{p.cliente_nombre}</strong>
                    </span>
                    <span className={`chip emb-chip-${estado}`}>{NOMBRE_ESTADO_PEDIDO[estado]}</span>
                  </div>
                  <div className="small quiet emb-productos">{p.productos || '—'}</div>
                  <div className="acciones xs" style={{ marginTop: 4 }}>
                    <ChipEtapa etapa={p.etapa} />
                    <span className="quiet">
                      {nombreDe(ENVIOS, p.envio)} ·{' '}
                      {p.fecha_entrega_programada ? `sale ${fechaCorta(p.fecha_entrega_programada)}` : `límite ${fechaCorta(p.fecha_limite)}`}
                    </span>
                    <span className="quiet num">
                      {r?.aprobadas ?? 0}/{r?.unidades ?? 0} revisadas · {r?.embaladas ?? 0}/{r?.unidades ?? 0} embaladas
                      {r?.bultos ? ` · ${r.bultos} bultos` : ''}
                    </span>
                    {(r?.fallas_abiertas ?? 0) > 0 && <span className="chip chip-atrasado">{r!.fallas_abiertas} fallas abiertas</span>}
                    {r?.ultimo_movimiento && <span className="faint">Último cambio {fechaHora(r.ultimo_movimiento)}</span>}
                  </div>
                  {observaciones.get(p.id)?.length ? <p className="xs" style={{ margin: '6px 0 0' }}>📝 {observaciones.get(p.id)!.join(' · ')}</p> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
