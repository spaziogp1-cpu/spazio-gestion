'use client';

import Link from 'next/link';
import { BotonBuscar } from './boton-buscar';
import { Marca } from './marca';
import { SelectorTema } from './tema';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import {
  IconoAjustes,
  IconoAvisos,
  IconoCalendario,
  IconoContenido,
  IconoEmbalaje,
  IconoEntregas,
  IconoFinanzas,
  IconoGiftCard,
  IconoCotizador,
  IconoInicio,
  IconoClientes,
  IconoMas,
  IconoMasMenu,
  IconoObjetivos,
  IconoPedidos,
  IconoProduccion,
  IconoProveedores,
  IconoShowroom,
  IconoStock,
  IconoTareas,
} from './iconos';

// Cada sección tiene su color de vidrio (se usa en el menú y en "Más").
export const SECCIONES = [
  { href: '/', nombre: 'Mi día', Icono: IconoInicio, color: 'amarillo' },
  { href: '/pedidos', nombre: 'Pedidos', Icono: IconoPedidos, color: 'naranja' },
  { href: '/cotizador', nombre: 'Cotizador', Icono: IconoCotizador, color: 'violeta' },
  { href: '/produccion', nombre: 'Producción', Icono: IconoProduccion, color: 'rosa' },
  { href: '/embalaje', nombre: 'Embalaje', Icono: IconoEmbalaje, color: 'rosa' },
  { href: '/stock', nombre: 'Stock', Icono: IconoStock, color: 'verde' },
  { href: '/entregas', nombre: 'Entregas', Icono: IconoEntregas, color: 'azul' },
  { href: '/tareas', nombre: 'Tareas', Icono: IconoTareas, color: 'violeta' },
  { href: '/calendario', nombre: 'Calendario', Icono: IconoCalendario, color: 'azul' },
  { href: '/showroom', nombre: 'Showroom', Icono: IconoShowroom, color: 'verde' },
  { href: '/objetivos', nombre: 'Objetivos', Icono: IconoObjetivos, color: 'rojo' },
  { href: '/proveedores', nombre: 'Proveedores', Icono: IconoProveedores, color: 'bronce' },
  { href: '/finanzas', nombre: 'Ingresos y egresos', Icono: IconoFinanzas, color: 'verde' },
  { href: '/clientes', nombre: 'Clientes', Icono: IconoClientes, color: 'naranja' },
  { href: '/gift-cards', nombre: 'Gift cards', Icono: IconoGiftCard, color: 'amarillo' },
  { href: '/contenido', nombre: 'Contenido', Icono: IconoContenido, color: 'rosa' },
  { href: '/avisos', nombre: 'Avisos', Icono: IconoAvisos, color: 'amarillo' },
  { href: '/ajustes', nombre: 'Ajustes', Icono: IconoAjustes, color: 'gris' },
];

function activo(path: string, href: string) {
  if (href === '/') return path === '/';
  if (href === '/pedidos') return path === '/pedidos' || (path.startsWith('/pedidos/') && path !== '/pedidos/nuevo');
  return path === href || path.startsWith(href + '/');
}

// Quien tiene el rol "embalaje" solo ve la sección Embalaje.
// "Ingresos y egresos" aparece solo para quienes están en finanzas_accesos.
export function seccionesPara(rol: string, finanzas = false) {
  if (rol === 'embalaje') return SECCIONES.filter((s) => s.href === '/embalaje');
  return finanzas ? SECCIONES : SECCIONES.filter((s) => s.href !== '/finanzas');
}

export function Sidebar({ nombre, avisos, rol = 'equipo', finanzas = false }: { nombre: string; avisos: number; rol?: string; finanzas?: boolean }) {
  const path = usePathname();
  const soloEmbalaje = rol === 'embalaje';
  return (
    <nav className="sidebar" aria-label="Principal">
      <Link href={soloEmbalaje ? '/embalaje' : '/'} className="marca" aria-label="Spazio Gestión">
        <Marca alto={38} />
      </Link>
      {!soloEmbalaje && (
        <>
          <Link href="/pedidos/nuevo" className="btn btn-primario">
            <IconoMas /> Nuevo pedido
          </Link>
          <BotonBuscar />
        </>
      )}
      {seccionesPara(rol, finanzas).map(({ href, nombre, Icono }) => (
        <Link key={href} href={href} className="navlink" aria-current={activo(path, href) ? 'page' : undefined}>
          <Icono className="navlink-icono" />
          <span className="navlink-txt">{nombre}</span>
          {href === '/avisos' && avisos > 0 && <span className="insignia">{avisos > 99 ? '99+' : avisos}</span>}
        </Link>
      ))}
      <div className="pie">
        <SelectorTema />
        <div className="pie-usuario">
          <span className="pie-avatar" aria-hidden="true">{nombre.trim().charAt(0).toUpperCase()}</span>
          <span className="pie-nombre">{nombre}</span>
          <form action="/auth/salir" method="post">
            <button className="btn btn-texto btn-chico">Salir</button>
          </form>
        </div>
      </div>
    </nav>
  );
}

const EN_BARRA = ['/', '/pedidos', '/tareas'];

export function TabBar({ avisos, rol = 'equipo' }: { avisos: number; rol?: string }) {
  const path = usePathname();
  if (rol === 'embalaje')
    return (
      <nav className="tabbar" aria-label="Principal">
        <Link href="/embalaje" className="tab" aria-current={activo(path, '/embalaje') ? 'page' : undefined}>
          <IconoEmbalaje /> Embalaje
        </Link>
        <form action="/auth/salir" method="post" className="tab" style={{ margin: 0 }}>
          <button className="btn btn-texto btn-chico">Salir</button>
        </form>
      </nav>
    );
  const enMas = !EN_BARRA.some((h) => activo(path, h)) && path !== '/pedidos/nuevo';
  return (
    <nav className="tabbar" aria-label="Principal">
      <Link href="/" className="tab" aria-current={activo(path, '/') ? 'page' : undefined}>
        <IconoInicio /> Mi día
        {avisos > 0 && <span className="insignia">{avisos > 9 ? '9+' : avisos}</span>}
      </Link>
      <Link href="/pedidos" className="tab" aria-current={activo(path, '/pedidos') ? 'page' : undefined}>
        <IconoPedidos /> Pedidos
      </Link>
      <Link href="/pedidos/nuevo" className="tab tab-mas" aria-label="Nuevo pedido">
        <IconoMas /> Nuevo
      </Link>
      <Link href="/tareas" className="tab" aria-current={activo(path, '/tareas') ? 'page' : undefined}>
        <IconoTareas /> Tareas
      </Link>
      <Link href="/mas" className="tab" aria-current={enMas ? 'page' : undefined}>
        <IconoMasMenu /> Más
      </Link>
    </nav>
  );
}

// Si alguien con rol "embalaje" llega a otra pantalla (por un link viejo, el historial…), vuelve a Embalaje.
// La pantalla de administración del embalaje tampoco es para ese rol.
export function SoloEmbalaje() {
  const path = usePathname();
  const router = useRouter();
  const permitido = path.startsWith('/embalaje') && !path.startsWith('/embalaje/control');
  useEffect(() => {
    if (!permitido) router.replace('/embalaje');
  }, [permitido, router]);
  return null;
}
