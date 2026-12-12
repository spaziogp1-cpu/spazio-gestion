-- =====================================================================
-- Spazio Design · Gestión · Stock compartido entre colores (Tienda Nube)
-- En la Mesa Helios sin Estante todos los colores usan la misma estructura:
-- cuando se vende un color, la app descuenta también los demás colores de
-- esa medida. Esta tabla anota cada orden procesada para no descontar dos veces.
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- =====================================================================

create table if not exists public.tiendanube_stock_compartido (
  orden_id      bigint not null,
  numero        integer,
  evento        text not null check (evento in ('venta','cancelacion')),
  estado        text not null default 'procesando' check (estado in ('procesando','hecho','error')),
  ajustes       jsonb not null default '[]'::jsonb,   -- variante, medida, stock antes y después
  detalle       text,
  recibido_en   timestamptz not null default now(),
  procesado_en  timestamptz,
  primary key (orden_id, evento)
);

alter table public.tiendanube_stock_compartido enable row level security;
drop policy if exists tn_stock_compartido_lee on public.tiendanube_stock_compartido;
create policy tn_stock_compartido_lee on public.tiendanube_stock_compartido for select to authenticated
  using ((select public.es_equipo()));
