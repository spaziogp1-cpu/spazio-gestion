// Plano de un producto del cotizador a la medida pedida.
// GET /cotizador/plano?producto=Mesa Luna&L=130&P=70&H=40[&descargar]
// Si la medida ya tiene plano en la carpeta PLANOS del Drive, baja ese PDF. Si no, arma uno nuevo
// con el mismo formato, adaptado a partir de los planos del modelo.
import { NextResponse } from 'next/server';
import { pedidoPlano } from '@/lib/planos/catalogo';
import { bajarDeDrive, buscarEnDrive, linkCarpeta, linkDescarga } from '@/lib/planos/drive';
import { nombreArchivo, planoPara } from '@/lib/planos/generar';
import plantillas from '@/lib/planos/plantillas.json';
import type { PlanoFuente } from '@/lib/planos/tipos';
import { miembroActual } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const texto = (msg: string, status = 404) => new NextResponse(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

function pdf(bytes: Uint8Array, nombre: string, descargar: boolean, origen: string) {
  const cuerpo = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const ascii = nombre.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/"/g, '');
  return new NextResponse(cuerpo, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${descargar ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      'Cache-Control': 'private, no-store',
      'X-Plano-Origen': origen,
    },
  });
}

export async function GET(req: Request) {
  await miembroActual();
  const url = new URL(req.url);
  const producto = url.searchParams.get('producto') ?? '';
  const descargar = url.searchParams.has('descargar');
  const valores: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    if (k !== 'producto' && k !== 'descargar') valores[k] = v;
  });

  const pedido = pedidoPlano(producto, valores);
  if (pedido.tipo === 'sin-modelo') return texto(`Todavía no hay planos de ${producto || 'este producto'} en la carpeta PLANOS del Drive.`);
  if (pedido.tipo === 'faltan-medidas') return texto(`Faltan medidas para armar el plano: ${pedido.faltan.join(', ')}.`, 400);
  if (pedido.tipo === 'solo-drive') {
    const link = linkCarpeta(pedido.carpeta);
    return link ? NextResponse.redirect(link) : texto('No se encontró la carpeta de planos de este modelo.');
  }

  const titulo = `${producto} ${pedido.medidas.join('x')}`;
  // 1. ¿Hay plano de esa medida en el Drive? (en vivo, si la app tiene acceso a la carpeta)
  try {
    const vivo = await buscarEnDrive(pedido.carpeta, pedido.medidas, pedido.variante);
    if (vivo) {
      const bytes = await bajarDeDrive(vivo.id);
      if (bytes) return pdf(bytes, `${nombreArchivo(titulo)}.pdf`, descargar, 'drive');
      return NextResponse.redirect(linkDescarga(vivo.id));
    }
  } catch {
    // Sin acceso a la carpeta: sigue con la lista incorporada.
  }

  // 2. La lista incorporada: si existe, ese; si no, uno adaptado.
  const r = await planoPara(plantillas as unknown as PlanoFuente[], pedido.carpeta, pedido.medidas, pedido.variante);
  if (r.tipo === 'drive') {
    const bytes = await bajarDeDrive(r.fuente.drive);
    if (bytes) return pdf(bytes, `${nombreArchivo(titulo)}.pdf`, descargar, 'drive');
    return NextResponse.redirect(linkDescarga(r.fuente.drive));
  }
  if (r.tipo === 'sin-plano') return texto(r.motivo);
  return pdf(r.pdf, r.nombre, descargar, r.metodo === 'regla' ? 'generado-regla' : 'generado-proporcion');
}
