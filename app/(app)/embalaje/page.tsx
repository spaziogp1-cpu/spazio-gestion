import type { Metadata } from 'next';
import Link from 'next/link';
import { ENVIOS, nombreDe } from '@/lib/constantes';
import { ETAPAS_BANDEJA, VISTAS_BANDEJA, entraEnBandeja, estadoPedido, type VistaBandeja as Vista } from '@/lib/embalaje';
import { diasEntre, fechaCorta, hoyAR } from '@/lib/fechas';
import { miembroActual } from '@/lib/sesion';
import type { EmbalajeResumen, Item, PedidoResumen } from '@/lib/tipos';
import { Bandeja, type FilaBandeja } from './bandeja';

export const metadata: Metadata = { title: 'Embalaje' };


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
  const ver = VISTAS_BANDEJA.some((v) => v.id === verParam) ? (verParam as Vista) : 'trabajar';
  const { miembro, supabase } = await miembroActual();
  const hoy = hoyAR();

  const { data } = await supabase
    .from('pedidos_resumen')
    .select('*')
    .in('etapa', ETAPAS_BANDEJA)
    .order('fecha_limite', { ascending: true })
    .limit(400);
  const pedidos = ((data ?? []) as PedidoResumen[]).filter(entraEnBandeja);

  const ids = pedidos.map((p) => p.id);
  const [resumenR, itemsR] = ids.length
    ? await Promise.all([
        supabase.from('embalaje_resumen').select('*').in('pedido_id', ids),
        // Para el buscador: color, material, tapa y puntas de cada producto.
        supabase.from('pedido_items').select('pedido_id, producto, modelo, color, puntas, tapa, material, medidas').in('pedido_id', ids),
      ])
    : [{ data: [], error: null }, { data: [] }];
  const sinMigracion = Boolean(resumenR.error);
  const resumen = new Map(((resumenR.data ?? []) as EmbalajeResumen[]).map((r) => [r.pedido_id, r]));

  const items = (itemsR.data ?? []) as (Pick<Item, 'producto' | 'modelo' | 'color' | 'puntas' | 'tapa' | 'material' | 'medidas'> & { pedido_id: string })[];
  const textoItems = new Map<string, string>();
  for (const it of items) {
    const t = [it.producto, it.modelo, it.color, it.puntas, it.tapa, it.material, it.medidas].filter(Boolean).join(' ');
    textoItems.set(it.pedido_id, `${textoItems.get(it.pedido_id) ?? ''} ${t}`);
  }

  const filas: FilaBandeja[] = pedidos.map((p) => {
    const r = resumen.get(p.id) ?? { ...VACIO, pedido_id: p.id };
    const estado = estadoPedido(r);
    // En fabricación van aparte; el resto se reparte por estado del control.
    const vista: Vista =
      p.etapa === 'en_fabricacion' && estado !== 'con_fallas' && estado !== 'embalado'
        ? 'fabricando'
        : estado === 'con_fallas'
          ? 'fallas'
          : estado === 'embalado' || p.etapa === 'embalada'
            ? 'listos'
            : 'trabajar';
    return {
      id: p.id,
      numero: p.numero,
      cliente: p.cliente_nombre,
      productos: p.productos,
      proveedores: p.etapa === 'en_fabricacion' ? p.prov_resumen : '',
      etapa: p.etapa,
      envio: `${nombreDe(ENVIOS, p.envio)}${p.cliente_localidad ? ` · ${p.cliente_localidad}` : ''}`,
      sale: cuandoSale(p, hoy),
      unidades: r.unidades,
      embaladas: r.embaladas,
      problemas: r.fallas_abiertas,
      estado,
      vista,
      buscar: [`#${p.numero}`, p.cliente_nombre, p.cliente_telefono, p.cliente_localidad, p.direccion_entrega, p.productos, textoItems.get(p.id), p.observaciones].filter(Boolean).join(' '),
    };
  });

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

      <Bandeja filas={filas} verInicial={ver} />
    </>
  );
}
