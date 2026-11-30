import type { Metadata } from 'next';
import Link from 'next/link';
import { IconoVolver } from '@/components/iconos';
import { hoyAR } from '@/lib/fechas';
import { leerReglaPlazo } from '@/lib/parametros';
import { miembroActual } from '@/lib/sesion';
import { datosParaPedido } from '@/lib/cotizador/a-pedido';
import type { MuebleStock } from '@/lib/tipos';
import FormPedido, { type ItemInicial } from './form-pedido';

export const metadata: Metadata = { title: 'Nuevo pedido' };

export default async function NuevoPedidoPage({
  searchParams,
}: {
  searchParams: Promise<{ nombre?: string; telefono?: string; canal?: string; presupuesto?: string; stock?: string }>;
}) {
  const inicial = await searchParams;
  const { miembro, supabase } = await miembroActual();
  const [{ data: equipo }, plazo, desde, { data: enStock }] = await Promise.all([
    supabase.from('equipo').select('id, nombre').eq('activo', true).order('nombre'),
    leerReglaPlazo(supabase),
    inicial.presupuesto ? datosParaPedido(inicial.presupuesto) : Promise.resolve(null),
    // Muebles en stock para sumar al pedido (si la tabla todavía no existe, queda vacío).
    supabase.from('stock').select('*').gt('cantidad', 0).order('producto').limit(300),
  ]);
  const presu = desde?.datos;
  const stock = ((enStock ?? []) as MuebleStock[]).map(itemDeStock);
  const elegido = inicial.stock ? stock.find((s) => s.stockId === inicial.stock) : undefined;

  return (
    <>
      <Link href="/pedidos" className="volver">
        <IconoVolver /> Pedidos
      </Link>
      <div className="cabecera">
        <h1>Nuevo pedido</h1>
      </div>
      {desde?.error && <p className="error-form">{desde.error}</p>}
      {inicial.stock && !elegido && <p className="error-form">Ese mueble ya no está disponible en stock.</p>}
      <FormPedido
        equipo={(equipo ?? []) as { id: string; nombre: string }[]}
        yo={miembro.id}
        hoy={hoyAR()}
        plazos={plazo.plazos}
        feriados={plazo.feriados}
        stock={stock}
        inicial={
          presu
            ? {
                nombre: presu.nombre,
                telefono: presu.telefono,
                canal: inicial.canal ?? '',
                cliente: presu.cliente,
                items: presu.items,
                total: presu.total,
                observaciones: presu.observaciones,
                presupuestoId: presu.presupuestoId,
                presupuestoNumero: presu.numero,
              }
            : elegido
              ? { nombre: inicial.nombre ?? '', telefono: inicial.telefono ?? '', canal: inicial.canal ?? 'showroom', items: [elegido] }
              : { nombre: inicial.nombre ?? '', telefono: inicial.telefono ?? '', canal: inicial.canal ?? '' }
        }
      />
    </>
  );
}

function itemDeStock(m: MuebleStock): ItemInicial {
  return {
    producto: m.producto,
    modelo: m.modelo ?? '',
    medidas: m.medidas ?? '',
    color: m.color ?? '',
    material: m.material ?? '',
    puntas: m.puntas ?? '',
    tapa: m.tapa ?? '',
    precio: m.precio != null ? Math.round(Number(m.precio)) : 0,
    cantidad: 1,
    stockId: m.id,
    stockQuedan: m.cantidad,
  };
}
