import type { Metadata } from 'next';
import { nombreEstadoEntrega } from '@/lib/entregas/tipos';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { IconoVolver, IconoWhatsApp } from '@/components/iconos';
import { ChipEtapa } from '@/components/pedido-fila';
import { CANALES, ENVIOS, ETAPAS, TIPOS_PAGO, TIPOS_VENTA, nombreDe } from '@/lib/constantes';
import { CATEGORIAS_FALLA, NOMBRE_ESTADO_PEDIDO, estadoPedido } from '@/lib/embalaje';
import { fechaCorta, fechaHora, fechaLarga, relativo } from '@/lib/fechas';
import { linkWhatsApp, plata } from '@/lib/formato';
import { leerReglaPlazo } from '@/lib/parametros';
import { miembroActual } from '@/lib/sesion';
import type { Archivo, Cliente, Comentario, EmbalajeResumen, Evento, FallaCalidad, Item, Pago, PedidoCosto, PedidoProveedor, PedidoResumen, Proveedor, Tarea } from '@/lib/tipos';
import { FilaProveedor, NuevoPedidoProveedor } from './proveedores-pedido';
import { ListaTareas, NuevaTarea } from '@/components/tareas';
import { CAMPOS_OCULTOS, autorEvento, textoEvento } from './historial';
import { BorrarPago, EditarPedido, FormComentario, FormPago, ItemEditable, NuevoItem, SelectorEtapa, SubirArchivos, BorrarArchivo, BotonRemito } from './partes';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { supabase } = await miembroActual();
  const { data } = await supabase.from('pedidos_resumen').select('numero, cliente_nombre').eq('id', id).maybeSingle();
  return { title: data ? `#${data.numero} ${data.cliente_nombre}` : 'Pedido' };
}

export default async function FichaPedido({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nuevo?: string }>;
}) {
  const { id } = await params;
  const { nuevo } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { miembro, supabase } = await miembroActual();

  // Todo de una vez: el cliente se trae a través del pedido para no esperar a tener su id.
  const [pR, clienteR, itemsR, pagosR, comentariosR, archivosR, eventosR, equipoR, provR, ppR, plazo, tareasR, remitoR, entregaR, costoR, embalajeR, fallasR] = await Promise.all([
    supabase.from('pedidos_resumen').select('*').eq('id', id).maybeSingle(),
    supabase.from('pedidos').select('cliente:clientes(*)').eq('id', id).maybeSingle(),
    supabase.from('pedido_items').select('*').eq('pedido_id', id).order('orden').order('creado_en'),
    supabase.from('pagos').select('*').eq('pedido_id', id).order('fecha').order('creado_en'),
    supabase.from('comentarios').select('id, texto, creado_en, autor:equipo(nombre)').eq('pedido_id', id).order('creado_en'),
    supabase.from('archivos').select('*').eq('pedido_id', id).order('creado_en'),
    supabase.from('eventos').select('*').eq('pedido_id', id).order('creado_en', { ascending: false }).limit(60),
    supabase.from('equipo').select('id, nombre, email').eq('activo', true).order('nombre'),
    supabase.from('proveedores').select('id, nombre, plazo_dias').eq('activo', true).order('nombre', { ascending: false }),
    supabase.from('proveedor_pendientes').select('*').eq('pedido_id', id).order('creado_en'),
    leerReglaPlazo(supabase),
    supabase.from('tareas_resumen').select('*').eq('pedido_id', id).order('estado').order('vencimiento', { nullsFirst: false }),
    supabase.from('remitos').select('version, estado, drive_url, error').eq('pedido_id', id).order('version', { ascending: false }).limit(1).maybeSingle(),
    // Entrega del pedido (la más reciente); si la migración 0022 no está, no se muestra.
    supabase
      .from('entregas')
      .select('id, estado, intento, motivos, fecha_acordada, franja_desde, franja_hasta')
      .eq('pedido_id', id)
      .order('intento', { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Costo total (migración 0033); si no está, se calcula con lo cargado acá.
    supabase.from('pedidos_costos').select('*').eq('pedido_id', id).maybeSingle(),
    // Embalaje y control de calidad (migración 0034); si no está, no se muestra.
    supabase.from('embalaje_resumen').select('*').eq('pedido_id', id).maybeSingle(),
    supabase.from('fallas_calidad').select('id, categoria, gravedad, descripcion').eq('pedido_id', id).eq('estado', 'abierta').order('creado_en'),
  ]);
  if (!pR.data) notFound();
  const p = pR.data as PedidoResumen;
  const remitoData = remitoR.data;
  const entregaData = entregaR.data;
  const entrega = entregaData as { id: string; estado: string; intento: number; motivos: string[]; fecha_acordada: string | null; franja_desde: string | null; franja_hasta: string | null } | null;
  const tareas = (tareasR.data ?? []) as Tarea[];
  const proveedores = (provR.data ?? []) as Proveedor[];
  const pedidosProv = (ppR.data ?? []) as PedidoProveedor[];
  const cliente = (clienteR.data as unknown as { cliente: Cliente } | null)?.cliente as Cliente;
  const items = (itemsR.data ?? []) as Item[];
  const pagos = (pagosR.data ?? []) as Pago[];
  const comentarios = (comentariosR.data ?? []) as unknown as Comentario[];
  const archivos = (archivosR.data ?? []) as Archivo[];
  const eventos = ((eventosR.data ?? []) as Evento[]).filter((ev) => !ev.campo || !CAMPOS_OCULTOS.has(ev.campo));
  const equipo = (equipoR.data ?? []) as { id: string; nombre: string; email: string }[];
  // A Vidpro se le pide el vidrio de todo menos las sillas; a STG, la estructura cromada (se elige a mano).
  const describir = (it: Item) =>
    [it.cantidad > 1 ? `${it.cantidad}×` : '', it.producto, it.modelo, it.material, it.medidas, it.color].filter(Boolean).join(' ');
  const conVidrio = items.filter((it) => !/silla/i.test(it.producto));
  const sugerencias: Record<string, string> = { STG: 'Estructura cromada · ' + items.map(describir).join(' · ') };
  if (conVidrio.length > 0) sugerencias.Vidpro = conVidrio.map(describir).join(' · ');
  const yaPedidos = pedidosProv.filter((x) => x.estado !== 'cancelado').map((x) => x.proveedor_id);

  // Costo total: la suma de lo que cobra cada proveedor (sin los cancelados).
  // Si no hay ningún precio cargado, el que vino de la planilla Huber.
  const activosProv = pedidosProv.filter((x) => x.estado !== 'cancelado');
  const conPrecio = activosProv.filter((x) => x.monto != null);
  const sinPrecio = activosProv.length - conPrecio.length;
  const costoPlanilla = (costoR.data as PedidoCosto | null)?.costo_planilla ?? null;
  const costoTotal =
    conPrecio.length > 0 ? conPrecio.reduce((s, x) => s + Number(x.monto), 0) : costoPlanilla != null ? Number(costoPlanilla) : null;
  const origenCosto = conPrecio.length > 0 ? 'proveedores' : costoPlanilla != null ? 'planilla' : 'sin_costo';
  const margen = costoTotal != null && Number(p.total) > 0 ? Number(p.total) - costoTotal : null;

  // Links temporales (1 hora) para ver los archivos privados.
  const urls = new Map<string, string>();
  if (archivos.length) {
    const { data: firmados } = await supabase.storage.from('archivos').createSignedUrls(
      archivos.map((a) => a.ruta),
      3600,
    );
    (firmados ?? []).forEach((f) => f.path && f.signedUrl && urls.set(f.path, f.signedUrl));
  }

  const iEtapa = ETAPAS.findIndex((e) => e.id === p.etapa);
  const pasos = ETAPAS.filter((e) => e.id !== 'cancelado');
  const wa = linkWhatsApp(cliente?.telefono);
  const nombrePorEmail = new Map(equipo.map((m) => [m.email.toLowerCase(), m.nombre]));
  const terminado = p.etapa === 'entregado' || p.etapa === 'cancelado';
  const embalaje = embalajeR.error ? null : (embalajeR.data as EmbalajeResumen | null);
  const estadoEmbalaje = embalaje ? estadoPedido(embalaje) : 'sin_empezar';
  const fallasAbiertas = (fallasR.data ?? []) as Pick<FallaCalidad, 'id' | 'categoria' | 'gravedad' | 'descripcion'>[];
  const mostrarEmbalaje = !embalajeR.error && p.etapa !== 'cancelado' && (['lista', 'embalada', 'envio_coordinado', 'entregado'].includes(p.etapa) || (embalaje?.controles ?? 0) > 0);

  return (
    <>
      <Link href="/pedidos" className="volver">
        <IconoVolver /> Pedidos
      </Link>

      {nuevo && <p className="aviso aviso-ok" style={{ marginBottom: 12 }}>Pedido #{p.numero} guardado.</p>}

      <div className="cabecera">
        <div>
          <div className="acciones" style={{ alignItems: 'center', marginBottom: 4 }}>
            <span className="mono faint">#{p.numero}</span>
            <ChipEtapa etapa={p.etapa} />
            {p.atrasado && <span className="chip chip-atrasado">Atrasado {-p.dias_restantes} días</span>}
          </div>
          <h1>{p.cliente_nombre}</h1>
          <p className="sub">
            {nombreDe(CANALES, p.canal)} · {nombreDe(TIPOS_VENTA, p.tipo_venta)} · vendido el {fechaLarga(p.fecha_venta)}
            {p.responsable_nombre && ` por ${p.responsable_nombre}`}
          </p>
        </div>
      </div>

      <div className="grid-ficha">
        {/* ================= Columna principal ================= */}
        <div className="col">
          <section className="card card-pad">
            {p.etapa !== 'cancelado' && (
              <div className={`etapas etapa-${p.etapa}`} aria-hidden>
                {pasos.map((e, i) => (
                  <span key={e.id} className={i <= iEtapa ? 'hecha' : ''} />
                ))}
              </div>
            )}
            <SelectorEtapa pedidoId={p.id} etapa={p.etapa} />
          </section>

          <section className="card">
            <div className="card-titulo">
              <h2>Productos</h2>
              <span className="quiet small">{items.length}</span>
            </div>
            <div className="seccion">
              {items.length === 0 && <p className="quiet small">Sin productos cargados.</p>}
              {items.map((it) => (
                <ItemEditable key={it.id} pedidoId={p.id} item={it} />
              ))}
              <NuevoItem pedidoId={p.id} />
            </div>
          </section>

          <section className="card">
            <div className="card-titulo">
              <h2>Proveedores</h2>
              <span className="quiet small">
                {pedidosProv.filter((x) => x.estado === 'pedido').length > 0
                  ? `${pedidosProv.filter((x) => x.estado === 'pedido').length} esperando`
                  : pedidosProv.length > 0
                    ? 'todo recibido'
                    : ''}
              </span>
            </div>
            <div className="seccion">
              <div className="costo-total">
                <div>
                  <div className="quiet small">Costo total</div>
                  <div className={`costo-total-valor num${costoTotal == null ? ' faint' : ''}`}>
                    {costoTotal != null ? plata(costoTotal) : 'Sin costo'}
                  </div>
                  <div className="xs faint" style={{ marginTop: 2 }}>
                    {origenCosto === 'proveedores'
                      ? `Suma de ${conPrecio.length} ${conPrecio.length === 1 ? 'proveedor' : 'proveedores'}`
                      : origenCosto === 'planilla'
                        ? 'Según la planilla Huber · al cargar precios acá, manda lo de acá'
                        : 'Cargá el precio de cada proveedor y se suma solo'}
                  </div>
                </div>
                {margen != null && (
                  <div style={{ textAlign: 'right' }}>
                    <div className="quiet small">Margen</div>
                    <div className="num" style={{ fontWeight: 650, fontSize: 18, color: margen >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                      {plata(margen)}
                    </div>
                    <div className="xs faint">{Math.round((margen / Number(p.total)) * 100)}% de {plata(p.total)}</div>
                  </div>
                )}
              </div>
              {sinPrecio > 0 && (
                <p className="xs" style={{ color: 'var(--warn)', fontWeight: 600, margin: '0 0 8px' }}>
                  {sinPrecio === 1 ? 'Falta el precio de 1 proveedor' : `Faltan los precios de ${sinPrecio} proveedores`}: el costo puede ser mayor.
                </p>
              )}
              {pedidosProv.length === 0 && (
                <p className="quiet small">
                  Todavía no se registró qué se pidió a Vidpro, STG u otro proveedor. Al registrarlo, el pedido pasa a “Pedido a fábrica”.
                </p>
              )}
              {pedidosProv.map((pp) => (
                <FilaProveedor key={pp.id} pp={pp} />
              ))}
              <NuevoPedidoProveedor
                pedidoId={p.id}
                proveedores={proveedores}
                feriados={plazo.feriados}
                abiertoInicial={false}
                sugerencias={sugerencias}
                yaPedidos={yaPedidos}
              />
            </div>
          </section>

          <section className="card">
            <div className="card-titulo">
              <h2>Tareas</h2>
              <span className="quiet small">{tareas.filter((t) => t.estado !== 'hecha').length || ''}</span>
            </div>
            <div className="seccion">
              <ListaTareas tareas={tareas} equipo={equipo.map(({ id, nombre }) => ({ id, nombre }))} contexto={false} agrupar={false} />
              <div style={{ marginTop: 10 }}>
                <NuevaTarea
                  equipo={equipo.map(({ id, nombre }) => ({ id, nombre }))}
                  yo={p.responsable_id ?? miembro.id}
                  pedidoId={p.id}
                  placeholder="Nueva tarea para este pedido… (ej: avisar al cliente)"
                />
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-titulo">
              <h2>Notas</h2>
            </div>
            <div className="seccion">
              {p.observaciones && (
                <div className="comentario">
                  <span className="quien">Observaciones de la venta</span>
                  <p>{p.observaciones}</p>
                </div>
              )}
              {comentarios.map((c) => (
                <div key={c.id} className="comentario">
                  <span className="quien">
                    {c.autor?.nombre ?? '—'}
                    <span className="cuando">{fechaHora(c.creado_en)}</span>
                  </span>
                  <p>{c.texto}</p>
                </div>
              ))}
              <FormComentario pedidoId={p.id} />
            </div>
          </section>

          <section className="card">
            <div className="card-titulo">
              <h2>Archivos</h2>
              <SubirArchivos pedidoId={p.id} />
            </div>
            <div className="seccion">
              <BotonRemito pedidoId={p.id} ultimo={remitoData as { version: number; estado: string; drive_url: string | null; error: string | null } | null} />
              {archivos.length === 0 ? (
                <p className="quiet small">Fotos de la mesa, comprobantes, planos. Hasta 20 MB cada uno.</p>
              ) : (
                <div className="archivos">
                  {archivos.map((a) => {
                    const url = urls.get(a.ruta);
                    const esImagen = a.tipo_mime?.startsWith('image/');
                    return (
                      <div key={a.id} className="archivo">
                        <a href={url} target="_blank" rel="noreferrer" className="mini" style={esImagen && url ? { backgroundImage: `url("${url}")` } : undefined}>
                          {!esImagen && (a.nombre.split('.').pop() ?? '').toUpperCase()}
                        </a>
                        <span className="nombre" title={a.nombre}>
                          {a.nombre}
                        </span>
                        <BorrarArchivo pedidoId={p.id} archivoId={a.id} nombre={a.nombre} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ================= Columna lateral ================= */}
        <div className="col">
          <section className="card">
            <div className="card-titulo">
              <h2>Pago</h2>
            </div>
            <div className="seccion">
              <div className="quiet small">Saldo por cobrar</div>
              <div className={`saldo-grande num${Number(p.saldo) > 0 ? '' : ' faint'}`}>{plata(p.saldo)}</div>
              <table className="tabla" style={{ marginTop: 8 }}>
                <tbody>
                  <tr>
                    <td>Total</td>
                    <td className="der num">{plata(p.total)}</td>
                  </tr>
                  {Number(p.precio_envio_cliente) > 0 && (
                    <tr>
                      <td>Envío</td>
                      <td className="der num">{plata(p.precio_envio_cliente)}</td>
                    </tr>
                  )}
                  {pagos.map((pg) => (
                    <tr key={pg.id}>
                      <td>
                        {nombreDe(TIPOS_PAGO, pg.tipo)} <span className="faint small">{fechaCorta(pg.fecha)}{pg.medio ? ` · ${pg.medio}` : ''}</span>
                      </td>
                      <td className="der num">
                        −{plata(pg.monto)} <BorrarPago pedidoId={p.id} pagoId={pg.id} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="seccion">
              <FormPago pedidoId={p.id} saldo={Number(p.saldo)} formaPago={p.forma_pago} />
            </div>
          </section>

          {mostrarEmbalaje && (
            <section className="card">
              <div className="card-titulo">
                <h2>Control y embalaje</h2>
                <span className={`chip emb-chip-${estadoEmbalaje}`}>{NOMBRE_ESTADO_PEDIDO[estadoEmbalaje]}</span>
              </div>
              <div className="seccion">
                <p className="small" style={{ margin: 0 }}>
                  {embalaje?.aprobadas ?? 0} de {embalaje?.unidades ?? 0} revisadas · {embalaje?.embaladas ?? 0} embaladas
                  {embalaje?.bultos ? ` · ${embalaje.bultos} ${embalaje.bultos === 1 ? 'bulto' : 'bultos'}` : ''}
                </p>
                {fallasAbiertas.length > 0 && (
                  <ul className="lista" style={{ marginTop: 8 }}>
                    {fallasAbiertas.map((f) => (
                      <li key={f.id} className="small" style={{ color: 'var(--danger)', padding: '2px 0' }}>
                        {CATEGORIAS_FALLA.find((c) => c.id === f.categoria)?.nombre ?? f.categoria}
                        {f.gravedad === 'grave' ? ' (grave)' : ''}: {f.descripcion}
                      </li>
                    ))}
                  </ul>
                )}
                {['envio_coordinado', 'entregado'].includes(p.etapa) && estadoEmbalaje !== 'embalado' && (
                  <p className="xs" style={{ color: 'var(--warn)', fontWeight: 600, margin: '8px 0 0' }}>
                    {p.etapa === 'entregado' ? 'Se entregó sin terminar el control.' : 'Está coordinado para entregar y el control no está terminado.'}
                  </p>
                )}
                <Link href={`/embalaje/${p.id}`} className="btn btn-chico" style={{ marginTop: 10 }}>
                  Abrir control
                </Link>
              </div>
            </section>
          )}

          <section className="card">
            <div className="card-titulo">
              <h2>Entrega</h2>
            </div>
            <div className="seccion">
              <dl className="datos">
                <div className="dato">
                  <dt>Fecha límite</dt>
                  <dd className={p.atrasado ? 'mal' : ''} style={p.atrasado ? { color: 'var(--danger)' } : undefined}>
                    {fechaCorta(p.fecha_limite)}
                    {!terminado && <span className="faint small"> · {relativo(p.dias_restantes)}</span>}
                  </dd>
                </div>
                <div className="dato">
                  <dt>Modalidad</dt>
                  <dd>{nombreDe(ENVIOS, p.envio)}</dd>
                </div>
                <div className="dato">
                  <dt>Programada</dt>
                  <dd>
                    {fechaCorta(p.fecha_entrega_programada)}
                    {p.fecha_entrega_programada && p.hora_entrega_programada && <span className="faint"> · {p.hora_entrega_programada.slice(0, 5)} h</span>}
                  </dd>
                </div>
                <div className="dato">
                  <dt>Entregado</dt>
                  <dd>{fechaCorta(p.fecha_entrega_real)}</dd>
                </div>
              </dl>
              {(p.direccion_entrega || cliente?.direccion) && (
                <p className="small" style={{ marginTop: 10 }}>
                  <span className="faint">Dirección: </span>
                  {p.direccion_entrega ?? [cliente.direccion, cliente.localidad].filter(Boolean).join(', ')}
                </p>
              )}
              {entrega && (
                <p className="small" style={{ marginTop: 8 }}>
                  <span className="faint">Reparto: </span>
                  <Link href={`/entregas?ver=${entrega.estado === 'revisar' ? 'revisar' : entrega.estado === 'lista' ? 'listas' : ['propuesta', 'confirmada', 'en_camino'].includes(entrega.estado) ? 'en-ruta' : 'cerradas'}#entrega-${entrega.id}`}>
                    {nombreEstadoEntrega(entrega.estado)}
                    {entrega.intento > 1 ? ` (intento ${entrega.intento})` : ''}
                  </Link>
                  {entrega.estado === 'revisar' && entrega.motivos.length > 0 && <span style={{ color: 'var(--danger)' }}> · {entrega.motivos.join(' · ')}</span>}
                  {entrega.fecha_acordada && <span className="faint"> · {fechaCorta(entrega.fecha_acordada)}{entrega.franja_desde && entrega.franja_hasta ? `, ${entrega.franja_desde.slice(0, 5)} a ${entrega.franja_hasta.slice(0, 5)}` : ''}</span>}
                </p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-titulo">
              <h2>Cliente</h2>
              <Link href={`/clientes/${cliente.id}`} className="btn btn-chico btn-fantasma">
                Ver
              </Link>
            </div>
            <div className="seccion">
              <dl className="datos">
                <div className="dato">
                  <dt>Teléfono</dt>
                  <dd>
                    {cliente.telefono ?? '—'}
                    {wa && (
                      <>
                        {' '}
                        <a href={wa} target="_blank" rel="noreferrer" className="btn btn-chico" style={{ marginTop: 4 }}>
                          <IconoWhatsApp /> WhatsApp
                        </a>
                      </>
                    )}
                  </dd>
                </div>
                <div className="dato">
                  <dt>Localidad</dt>
                  <dd>{cliente.localidad ?? '—'}</dd>
                </div>
                {cliente.email && (
                  <div className="dato">
                    <dt>Email</dt>
                    <dd>{cliente.email}</dd>
                  </div>
                )}
                {cliente.dni && (
                  <div className="dato">
                    <dt>DNI</dt>
                    <dd className="mono">{cliente.dni}</dd>
                  </div>
                )}
              </dl>
            </div>
          </section>

          <EditarPedido p={p} equipo={equipo.map(({ id, nombre }) => ({ id, nombre }))} />

          <section className="card">
            <details>
              <summary className="card-titulo" style={{ cursor: 'pointer', listStyle: 'none', borderBottom: 0 }}>
                <h2>Historial</h2>
                <span className="quiet small">{eventos.length} cambios</span>
              </summary>
              <div className="seccion">
                <ul className="historial">
                  {eventos.map((ev) => (
                    <li key={ev.id}>
                      <span className="cuando">{fechaHora(ev.creado_en)}</span>
                      <span>
                        <strong>{autorEvento(ev.usuario_email, nombrePorEmail)}</strong>{' '}
                        {textoEvento(ev)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          </section>
        </div>
      </div>
    </>
  );
}
