-- =====================================================================
-- Spazio Design · Gestión · Costo total por pedido y cuentas corrientes
--
-- 1. Costo total de cada pedido: la suma de lo que cobra cada proveedor
--    (el precio cargado en "Proveedores" dentro del pedido, sin contar los
--    cancelados). Si el pedido no tiene ningún precio cargado, se usa el
--    costo traído de la planilla Huber ("Ventas Negocio", columna COSTO).
-- 2. Cuenta corriente con cada proveedor (Vidpro, STG, Alberto, Belén,
--    Guido…): todo lo que se le pidió con precio (pedidos de clientes y de
--    stock) menos los pagos que se le hicieron. El saldo es lo que se le debe.
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- Después, para completar los costos viejos, correr
-- supabase/importaciones/2026-12_costos_huber.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Costo traído de la planilla (solo para pedidos sin precios cargados)
-- ---------------------------------------------------------------------
alter table public.pedidos
  add column if not exists costo_planilla numeric(14,2) check (costo_planilla is null or costo_planilla >= 0);

comment on column public.pedidos.costo_planilla is
  'Costo total según la planilla Huber. Solo se usa si el pedido no tiene precios de proveedores cargados.';

create or replace view public.pedidos_costos with (security_invoker = true) as
select
  p.id                                    as pedido_id,
  p.numero,
  c.nombre                                as cliente_nombre,
  p.fecha_venta,
  p.etapa,
  p.total,
  coalesce(pv.costo, 0)                   as costo_proveedores,
  coalesce(pv.con_precio, 0)              as prov_con_precio,
  coalesce(pv.sin_precio, 0)              as prov_sin_precio,
  p.costo_planilla,
  case
    when coalesce(pv.con_precio, 0) > 0 then pv.costo
    else p.costo_planilla
  end                                     as costo_total,
  case
    when coalesce(pv.con_precio, 0) > 0 then 'proveedores'
    when p.costo_planilla is not null   then 'planilla'
    else 'sin_costo'
  end                                     as origen_costo
from public.pedidos p
join public.clientes c on c.id = p.cliente_id
left join lateral (
  select sum(pp.monto)                               as costo,
         count(*) filter (where pp.monto is not null) as con_precio,
         count(*) filter (where pp.monto is null)     as sin_precio
  from public.pedidos_proveedor pp
  where pp.pedido_id = p.id and pp.estado <> 'cancelado'
) pv on true;

-- ---------------------------------------------------------------------
-- 2. Pagos a proveedores (lo que baja la cuenta corriente)
-- ---------------------------------------------------------------------
create table if not exists public.pagos_proveedor (
  id            uuid primary key default gen_random_uuid(),
  proveedor_id  uuid not null references public.proveedores(id) on delete cascade,
  fecha         date not null default public.hoy_ar(),
  monto         numeric(14,2) not null check (monto > 0),
  medio         text,                    -- transferencia, efectivo, cheque…
  nota          text,
  creado_por    uuid references public.equipo(id),
  creado_en     timestamptz not null default now()
);
create index if not exists pagos_proveedor_prov on public.pagos_proveedor (proveedor_id, fecha);

alter table public.pagos_proveedor enable row level security;
drop policy if exists pagos_proveedor_todo on public.pagos_proveedor;
create policy pagos_proveedor_todo on public.pagos_proveedor for all to authenticated
  using ((select public.es_equipo())) with check ((select public.es_equipo()));

-- Resumen de la cuenta corriente de cada proveedor.
create or replace view public.proveedores_cuentas with (security_invoker = true) as
select
  pr.id                                   as proveedor_id,
  pr.nombre,
  pr.que_provee,
  pr.activo,
  coalesce(pp.pedido, 0)                  as total_pedido,
  coalesce(pg.pagado, 0)                  as total_pagado,
  coalesce(pp.pedido, 0) - coalesce(pg.pagado, 0) as saldo,
  coalesce(pp.cantidad, 0)                as cantidad_pedidos,
  coalesce(pp.sin_precio, 0)              as sin_precio,
  greatest(pp.ultimo, pg.ultimo)          as ultimo_movimiento
from public.proveedores pr
left join lateral (
  select sum(x.monto)                               as pedido,
         count(*)                                   as cantidad,
         count(*) filter (where x.monto is null)    as sin_precio,
         max(x.fecha_pedido)                        as ultimo
  from public.pedidos_proveedor x
  where x.proveedor_id = pr.id and x.estado <> 'cancelado'
) pp on true
left join lateral (
  select sum(y.monto) as pagado, max(y.fecha) as ultimo
  from public.pagos_proveedor y
  where y.proveedor_id = pr.id
) pg on true;

-- Los proveedores de siempre (por si alguno no está cargado).
insert into public.proveedores (nombre, que_provee, plazo_dias) values
  ('Alberto', 'Estructura de la Silla Cesca', 25),
  ('Belén', 'Tapicería', 25),
  ('Guido', 'Tapas de melamina', 25)
on conflict (nombre) do nothing;
