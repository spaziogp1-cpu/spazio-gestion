import type { Metadata } from 'next';
import Link from 'next/link';
import { nombreDe, UBICACIONES_STOCK } from '@/lib/constantes';
import { plata } from '@/lib/formato';
import { miembroActual } from '@/lib/sesion';
import type { MuebleStock } from '@/lib/tipos';
import { FormMueble, TarjetaMueble } from './partes';

export const metadata: Metadata = { title: 'Stock' };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ ver?: string; donde?: string }> }) {
  const { ver, donde } = await searchParams;
  const verAgotados = ver === 'agotados';
  const { miembro, supabase } = await miembroActual();

  const { data, error } = await supabase.from('stock').select('*').order('creado_en', { ascending: false }).limit(500);

  if (error) {
    return (
      <>
        <div className="cabecera">
          <h1>Stock</h1>
        </div>
        <p className="aviso aviso-mal">
          Falta preparar la base de datos: corré <code>supabase/migrations/0029_stock.sql</code> en Supabase → SQL Editor.
        </p>
      </>
    );
  }

  const todos = (data ?? []) as MuebleStock[];
  const disponibles = todos.filter((m) => m.cantidad > 0);
  const agotados = todos.filter((m) => m.cantidad <= 0);
  const base = verAgotados ? agotados : disponibles;
  const lista = donde ? base.filter((m) => m.ubicacion === donde) : base;

  const unidades = disponibles.reduce((s, m) => s + m.cantidad, 0);
  const valor = disponibles.reduce((s, m) => s + (Number(m.precio) || 0) * m.cantidad, 0);
  const ubicacionesUsadas = UBICACIONES_STOCK.filter((u) => base.some((m) => m.ubicacion === u.id));

  // Links temporales (1 hora) para ver las fotos, que están en el almacenamiento privado.
  const urls = new Map<string, string>();
  const rutas = lista.map((m) => m.foto_ruta).filter((r): r is string => Boolean(r));
  if (rutas.length) {
    const { data: firmados } = await supabase.storage.from('archivos').createSignedUrls(rutas, 3600);
    (firmados ?? []).forEach((f) => f.path && f.signedUrl && urls.set(f.path, f.signedUrl));
  }

  const href = (v: string | null, d: string | null) => {
    const q = new URLSearchParams();
    if (v) q.set('ver', v);
    if (d) q.set('donde', d);
    const s = q.toString();
    return s ? `/stock?${s}` : '/stock';
  };

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Stock</h1>
          <p className="sub">
            Entrega inmediata · {unidades} {unidades === 1 ? 'mueble' : 'muebles'}
            {valor > 0 && ` · ${plata(valor)} a precio de venta`}
          </p>
        </div>
      </div>

      <FormMueble />

      <div className="filtros">
        <Link href={href(null, donde ?? null)} className="filtro" aria-current={!verAgotados ? 'true' : undefined}>
          Disponibles <span className="n">{disponibles.length}</span>
        </Link>
        <Link href={href('agotados', donde ?? null)} className="filtro" aria-current={verAgotados ? 'true' : undefined}>
          Vendidos / agotados <span className="n">{agotados.length}</span>
        </Link>
        {ubicacionesUsadas.length > 1 &&
          ubicacionesUsadas.map((u) => (
            <Link
              key={u.id}
              href={href(verAgotados ? 'agotados' : null, donde === u.id ? null : u.id)}
              className="filtro"
              aria-current={donde === u.id ? 'true' : undefined}
            >
              {u.nombre}
            </Link>
          ))}
      </div>

      {lista.length === 0 ? (
        <p className="vacio">
          {verAgotados
            ? 'Todavía no se vendió nada del stock.'
            : donde
              ? `No hay muebles en ${nombreDe(UBICACIONES_STOCK, donde).toLowerCase()}.`
              : 'No hay muebles cargados en stock. Tocá «+ Cargar mueble» para sumar el primero.'}
        </p>
      ) : (
        <div className="objetivos-grid">
          {lista.map((m) => (
            <TarjetaMueble key={m.id} m={m} foto={m.foto_ruta ? (urls.get(m.foto_ruta) ?? null) : null} esAdmin={miembro.rol === 'admin'} />
          ))}
        </div>
      )}
    </>
  );
}
