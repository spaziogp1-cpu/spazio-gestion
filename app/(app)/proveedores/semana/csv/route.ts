// Planilla semanal de un proveedor (sábado a viernes) para abrir en Excel o Google Sheets.
import { NextResponse } from 'next/server';
import { fechaLarga, hoyAR } from '@/lib/fechas';
import { leerSemana } from '@/lib/proveedores/semana';
import { miembroActual } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const celda = (v: string | number | null | undefined) => {
  const t = v == null ? '' : String(v);
  return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams.get('p') ?? '';
  const desdeParam = url.searchParams.get('desde');
  if (!/^[0-9a-f-]{36}$/i.test(p)) return new NextResponse('Falta el proveedor', { status: 400 });
  const { supabase } = await miembroActual();
  const { data: prov } = await supabase.from('proveedores').select('id, nombre').eq('id', p).maybeSingle();
  if (!prov) return new NextResponse('No encontrado', { status: 404 });

  const fecha = desdeParam && /^\d{4}-\d{2}-\d{2}$/.test(desdeParam) ? desdeParam : hoyAR();
  const semana = await leerSemana(supabase, prov.id, prov.nombre, fecha);

  const lineas = [
    ['Fecha', 'Cantidad', 'Producto', 'Precio', 'Cliente', 'Color del vidrio'].join(';'),
    ...semana.filas.map((f) =>
      [
        fechaLarga(f.fecha),
        f.cantidad ?? '',
        f.producto,
        f.primera && f.precio != null ? Math.round(f.precio) : '',
        f.numero ? `${f.cliente} (#${f.numero})` : f.cliente,
        f.color,
      ]
        .map(celda)
        .join(';'),
    ),
    ['Total', semana.unidades, '', Math.round(semana.total), '', ''].map(celda).join(';'),
  ];
  const nombre = `${prov.nombre} semana ${semana.desde} a ${semana.hasta}.csv`.replace(/[^\w .-]/g, '');
  return new NextResponse('﻿' + lineas.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nombre}"`,
    },
  });
}
