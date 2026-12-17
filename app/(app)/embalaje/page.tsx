import type { Metadata } from 'next';
import Link from 'next/link';
import { ChipEtapa } from '@/components/pedido-fila';
import { ENVIOS, nombreDe } from '@/lib/constantes';
import { ETAPAS_BANDEJA, NOMBRE_ESTADO_PEDIDO, entraEnBandeja, estadoPedido } from '@/lib/embalaje';
import { diasEntre, fechaCorta, hoyAR } from '@/lib/fechas';
import { miembroActual } from '@/lib/sesion';
import type { EmbalajeResumen, PedidoResumen } from '@/lib/tipos';

export const metadata: Metadata = { title: 'Embalaje' };

const VISTAS = [
  { id: 'trabajar', nombre: 'Para embalar' },
  { id: 'fabricando', nombre: 'En fabricación' },
  { id: 'fallas', nombre: 'Con problemas' },
  { id: 'listos', nombre: 'Embalados' },
] as const;

const VACIO: EmbalajeResumen = {
  pedido_id: '',
  unidades: 0,
  controles: 0,
  aprobadas: 0,
  embaladas: 0,
  en_curso: 0,
  fallas_abiertas: 0,
  fallas_graves: 0,
  fallas_total: 0,
  bultos: 0,
  ultimo_movimiento: null,
  estado_control: 'sin_empezar',
};

// Cuándo sale: la entrega programada si hay, si no la fecha límite.
function cuandoSale(p: PedidoResumen, hoy: string) {
  const fecha = p.fecha_entrega_programada ?? p.fecha_limite;
  const dias = diasEntre(hoy, fecha);
  const programada = Boolean(p.fecha_entrega_programada);
  const hora = programada && p.hora_entrega_programada ? ` · ${p.hora_entrega_programada.slice(0, 5)} h` : '';
  let texto = `${programada ? 'Sale' : 'Límite'} ${fechaCorta(fecha)}${hora}`;
  if (dias === 0) texto = `${programada ? 'Sale HOY' : 'Vence HOY'}${hora}`;
  else if (dias === 1) texto = `${programada ? 'Sale mañana' : 'Vence mañana'}${hora}`;
  else if (dias < 0) texto = `${programada ? 'Salía' : 'Venció'} el ${fechaCorta(fecha)}`;
  return { texto, urgente: dias <= 1, dias };
}

export default async function EmbalajePage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const { ver: verParam } = await searchParams;
  const ver = VISTAS.some((v) => v.id === verParam) ? (verParam as (typeof VISTAS)[number]['id']) : 'trabajar';
  const { miembro, supabase } = await miembroActual();
  const hoy = hoyAR();

  const { data } = await supabase
    .from('pedidos_resumen')
    .select('*')
    .in('etapa', ETAPAS_BANDEJA)
    .order('fecha_limite', { ascending: true })
    .limit(400);
  const pedidos = ((data ?? []) as PedidoResumen[]).filter(entraEnBandeja);

  const resumenR = pedidos.length
    ? await supabase.from('embalaje_resumen').select('*').in('pedido_id', pedidos.map((p) => p.id))
    : { data: [], error: null };
  const sinMigracion = Boolean(resumenR.error);
  const resumen = new Map(((resumenR.data ?? []) as EmbalajeResumen[]).map((r) => [r.pedido_id, r]));

  const filas = pedidos.map((p) => {
    const r = resumen.get(p.id) ?? { ...VACIO, pedido_id: p.id };
    return { p, r, estado: estadoPedido(r), sale: cuandoSale(p, hoy) };
  });
  // En fabricación van aparte; el resto se reparte por estado del control.
  const enVista = (f: (typeof filas)[number], v: string) => {
    if (f.p.etapa === 'en_fabricacion' && f.estado !== 'con_fallas' && f.estado !== 'embalado') return v === 'fabricando';
    if (f.estado === 'con_fallas') return v === 'fallas';
    if (f.estado === 'embalado' || f.p.etapa === 'embalada') return v === 'listos';
    return v === 'trabajar';
  };
  const cuenta = Object.fromEntries(VISTAS.map((v) => [v.id, filas.filter((f) => enVista(f, v.id)).length])) as Record<(typeof VISTAS)[number]['id'], number>;
  const visibles = filas.filter((f) => enVista(f, ver)).sort((a, b) => a.sale.dias - b.sale.dias || a.p.numero - b.p.numero);

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Embalaje</h1>
          <p className="sub">Tocá un pedido, revisá las mesas y confirmá que quedaron embaladas. Si ves que se terminó uno en fabricación, marcalo como fabricado.</p>
        </div>
        {miembro.rol !== 'embalaje' && (
          <Link href="/embalaje/control" className="btn btn-chico">
            Estado para administración
          </Link>
        )}
      </div>

      {sinMigracion && (
        <p className="aviso aviso-mal" style={{ marginBottom: 12 }}>
          Falta correr la migración 0034_embalaje_calidad.sql en Supabase para guardar los controles.
        </p>
      )}

      <nav className="filtros" aria-label="Vistas">
        {VISTAS.map((v) => (
          <Link key={v.id} href={v.id === 'trabajar' ? '/embalaje' : `/embalaje?ver=${v.id}`} className="filtro" aria-current={ver === v.id ? 'true' : undefined}>
            {v.nombre} <span className="n">{cuenta[v.id]}</span>
          </Link>
        ))}
      </nav>

      {visibles.length === 0 ? (
        <div className="card vacio">
          {ver === 'trabajar' ? 'No hay pedidos fabricados esperando embalaje.' : ver === 'fabricando' ? 'No hay pedidos en fabricación.' : ver === 'fallas' ? 'No hay pedidos con problemas.' : 'Todavía no hay pedidos embalados.'}
        </div>
      ) : (
        <ul className="lista emb-bandeja">
          {visibles.map(({ p, r, estado, sale }) => (
            <li key={p.id}>
              <Link href={`/embalaje/${p.id}`} className={`card emb-tarjeta${estado === 'con_fallas' ? ' emb-tarjeta-falla' : ''}`}>
                <div className="emb-tarjeta-arriba">
                  <span className="emb-numero mono">#{p.numero}</span>
                  <span className={`chip emb-chip-${estado}`}>{NOMBRE_ESTADO_PEDIDO[estado]}</span>
                </div>
                <div className="emb-cliente">{p.cliente_nombre}</div>
                <div className="emb-productos">{p.productos || 'Sin productos cargados'}</div>
                {p.etapa === 'en_fabricacion' && p.prov_resumen && <div className="xs faint" style={{ marginTop: 2 }}>{p.prov_resumen}</div>}
                <div className="emb-meta">
                  <span className={sale.urgente ? 'emb-urgente' : undefined}>{sale.texto}</span>
                  <span>{nombreDe(ENVIOS, p.envio)}{p.cliente_localidad ? ` · ${p.cliente_localidad}` : ''}</span>
                </div>
                <div className="emb-progreso" aria-label={`${r.embaladas} de ${r.unidades} embaladas`}>
                  <div className="emb-progreso-pista">
                    <span style={{ width: `${r.unidades ? Math.round((r.embaladas / r.unidades) * 100) : 0}%` }} />
                  </div>
                  <span className="small num">
                    {r.embaladas}/{r.unidades} embaladas
                  </span>
                </div>
                <div className="acciones emb-etiquetas">
                  <ChipEtapa etapa={p.etapa} />
                  {r.fallas_abiertas > 0 && (
                    <span className="chip chip-atrasado">
                      {r.fallas_abiertas} {r.fallas_abiertas === 1 ? 'problema' : 'problemas'}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
