import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { IconoVolver } from '@/components/iconos';
import { ChipEtapa } from '@/components/pedido-fila';
import { ENVIOS, nombreDe } from '@/lib/constantes';
import { NOMBRE_ESTADO_PEDIDO, describirItem, estadoPedido } from '@/lib/embalaje';
import { fechaCorta } from '@/lib/fechas';
import { miembroActual } from '@/lib/sesion';
import type { ControlCalidad, EmbalajeResumen, FallaCalidad, Item, PedidoResumen } from '@/lib/tipos';
import { EmbalarTodo, ListaFallas, MarcarFabricado, MesaControl, type Foto } from './partes';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { supabase } = await miembroActual();
  const { data } = await supabase.from('pedidos_resumen').select('numero, cliente_nombre').eq('id', id).maybeSingle();
  return { title: data ? `Embalaje #${data.numero} ${data.cliente_nombre}` : 'Embalaje' };
}

export default async function EmbalajePedido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { miembro, supabase } = await miembroActual();
  const operario = miembro.rol === 'embalaje';

  // Crea los controles que falten (uno por mesa). Si la migración no está, se avisa abajo.
  const preparado = await supabase.rpc('embalaje_preparar', { p_pedido: id });

  const [pR, clienteR, itemsR, controlesR, fallasR, archivosR, equipoR, resumenR] = await Promise.all([
    supabase.from('pedidos_resumen').select('*').eq('id', id).maybeSingle(),
    supabase.from('pedidos').select('cliente:clientes(direccion, localidad)').eq('id', id).maybeSingle(),
    supabase.from('pedido_items').select('*').eq('pedido_id', id).order('orden').order('creado_en'),
    supabase.from('controles_calidad').select('*').eq('pedido_id', id).order('unidad'),
    supabase.from('fallas_calidad').select('*').eq('pedido_id', id).order('creado_en', { ascending: false }),
    supabase.from('archivos').select('id, nombre, ruta, tipo_mime, control_id, falla_id').eq('pedido_id', id).or('control_id.not.is.null,falla_id.not.is.null'),
    supabase.from('equipo').select('id, nombre'),
    supabase.from('embalaje_resumen').select('*').eq('pedido_id', id).maybeSingle(),
  ]);
  if (!pR.data) notFound();
  const p = pR.data as PedidoResumen;
  const cliente = (clienteR.data as unknown as { cliente: { direccion: string | null; localidad: string | null } } | null)?.cliente;
  const items = (itemsR.data ?? []) as Item[];
  const ordenItem = new Map(items.map((it, i) => [it.id, i]));
  const controles = ((controlesR.data ?? []) as ControlCalidad[]).sort(
    (a, b) => (ordenItem.get(a.item_id) ?? 0) - (ordenItem.get(b.item_id) ?? 0) || a.unidad - b.unidad,
  );
  const fallas = (fallasR.data ?? []) as FallaCalidad[];
  const nombres = Object.fromEntries(((equipoR.data ?? []) as { id: string; nombre: string }[]).map((m) => [m.id, m.nombre]));
  const resumen = resumenR.data as EmbalajeResumen | null;

  // Links temporales (1 hora) para ver las fotos.
  const archivos = (archivosR.data ?? []) as { id: string; nombre: string; ruta: string; tipo_mime: string | null; control_id: string | null; falla_id: string | null }[];
  const urls = new Map<string, string>();
  if (archivos.length) {
    const { data: firmados } = await supabase.storage.from('archivos').createSignedUrls(archivos.map((a) => a.ruta), 3600);
    (firmados ?? []).forEach((f) => f.path && f.signedUrl && urls.set(f.path, f.signedUrl));
  }
  const fotos: Foto[] = archivos.map((a) => ({ id: a.id, nombre: a.nombre, url: urls.get(a.ruta) ?? null, control_id: a.control_id, falla_id: a.falla_id }));

  const cuantasPorItem = new Map(items.map((it) => [it.id, it.cantidad]));
  const estado = resumen ? estadoPedido(resumen) : 'sin_empezar';
  const direccion = p.direccion_entrega ?? [cliente?.direccion, cliente?.localidad].filter(Boolean).join(', ');
  const conProblema = new Set(fallas.filter((f) => f.estado === 'abierta').map((f) => f.control_id));
  const listasParaTodo = controles.filter((c) => c.estado !== 'embalada' && !conProblema.has(c.id)).length;

  return (
    <>
      <Link href="/embalaje" className="volver">
        <IconoVolver /> Embalaje
      </Link>

      <div className="cabecera" style={{ marginBottom: 14 }}>
        <div>
          <div className="acciones" style={{ alignItems: 'center', marginBottom: 4 }}>
            <span className="mono faint">#{p.numero}</span>
            <ChipEtapa etapa={p.etapa} />
            <span className={`chip emb-chip-${estado}`}>{NOMBRE_ESTADO_PEDIDO[estado]}</span>
          </div>
          <h1>{p.cliente_nombre}</h1>
          <p className="sub">
            {nombreDe(ENVIOS, p.envio)}
            {p.fecha_entrega_programada
              ? ` · sale ${fechaCorta(p.fecha_entrega_programada)}${p.hora_entrega_programada ? ` ${p.hora_entrega_programada.slice(0, 5)} h` : ''}`
              : ` · límite ${fechaCorta(p.fecha_limite)}`}
            {direccion ? ` · ${direccion}` : ''}
          </p>
        </div>
        {!operario && (
          <Link href={`/pedidos/${p.id}`} className="btn btn-chico btn-fantasma">
            Ver pedido
          </Link>
        )}
      </div>

      {preparado.error && (
        <p className="aviso aviso-mal" style={{ marginBottom: 12 }}>
          Falta correr la migración 0034_embalaje_calidad.sql en Supabase para guardar los controles.
        </p>
      )}

      {p.observaciones && (
        <div className="card card-pad emb-observaciones" style={{ marginBottom: 12 }}>
          <div className="etiqueta">Observaciones de la venta</div>
          <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{p.observaciones}</p>
        </div>
      )}

      {resumen && resumen.unidades > 0 && (
        <div className="emb-progreso emb-progreso-grande" style={{ marginBottom: 14 }}>
          <div className="emb-progreso-pista">
            <span style={{ width: `${Math.round((resumen.embaladas / resumen.unidades) * 100)}%` }} />
          </div>
          <span className="small num">
            {resumen.embaladas} de {resumen.unidades} embaladas
            {resumen.bultos > 0 ? ` · ${resumen.bultos} ${resumen.bultos === 1 ? 'bulto' : 'bultos'}` : ''}
          </span>
        </div>
      )}

      {estado === 'embalado' && (
        <p className="aviso aviso-ok" style={{ marginBottom: 12 }}>
          Todo embalado y sin problemas: listo para {p.envio === 'retira' ? 'que lo retiren' : 'el envío'}.
        </p>
      )}

      {(p.etapa === 'en_fabricacion' || p.etapa === 'senado') && (
        <MarcarFabricado pedidoId={p.id} productos={p.productos} proveedores={p.prov_resumen} />
      )}

      {controles.length === 0 && !preparado.error && <div className="card vacio">Este pedido no tiene productos cargados.</div>}

      {p.etapa !== 'en_fabricacion' && p.etapa !== 'senado' && listasParaTodo > 1 && <EmbalarTodo pedidoId={p.id} cuantas={listasParaTodo} />}

      <div className="col" hidden={p.etapa === 'en_fabricacion' || p.etapa === 'senado'}>
        {controles.map((c) => {
          const it = items.find((x) => x.id === c.item_id);
          const d = it ? describirItem(it) : { titulo: 'Producto', detalle: '' };
          const total = cuantasPorItem.get(c.item_id) ?? 1;
          return (
            <MesaControl
              key={c.id}
              pedidoId={p.id}
              control={c}
              titulo={total > 1 ? `${d.titulo} (${c.unidad} de ${total})` : d.titulo}
              detalle={d.detalle}
              fallas={fallas.filter((f) => f.control_id === c.id)}
              fotos={fotos}
              nombres={nombres}
            />
          );
        })}
      </div>

      {!operario && fallas.length > 0 && (
        <section className="card" style={{ marginTop: 16 }}>
          <div className="card-titulo">
            <h2>Problemas avisados</h2>
            <span className="quiet small">{fallas.filter((f) => f.estado === 'abierta').length} abiertas</span>
          </div>
          <div className="seccion">
            <ListaFallas fallas={fallas} fotos={fotos} nombres={nombres} />
          </div>
        </section>
      )}
    </>
  );
}
