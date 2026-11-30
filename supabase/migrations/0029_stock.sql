-- =====================================================================
-- Spazio Design · Gestión · Stock para entrega inmediata
-- Muebles ya hechos que están a la venta: se cargan con foto, cantidad y
-- precio, y al venderlos se arma el pedido y se descuenta del stock.
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- =====================================================================

create table if not exists public.stock (
  id              uuid primary key default gen_random_uuid(),
  producto        text not null,            -- mesa ratona, mesa alta, silla…
  modelo          text,                     -- lucero, eclipse, cesca…
  color           text,
  puntas          text,
  tapa            text,
  material        text,                     -- 10mm, 5+5…
  medidas         text,                     -- 120x60x40
  cantidad        integer not null default 1 check (cantidad >= 0),
  precio          numeric(14,2),            -- precio de venta (opcional)
  ubicacion       text not null default 'showroom'
                    check (ubicacion in ('showroom','deposito','fabrica','cafeteria','otro')),
  foto_ruta       text,                     -- ruta dentro del bucket "archivos"
  notas           text,
  creado_por      uuid references public.equipo(id),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

create index if not exists stock_disponible_idx on public.stock (cantidad desc, creado_en desc);

drop trigger if exists stock_actualizado on public.stock;
create trigger stock_actualizado before update on public.stock
  for each row execute function public.tocar_actualizado_en();

-- Cada entrada y salida queda anotada (alta, venta, ajuste a mano).
create table if not exists public.stock_movimientos (
  id          uuid primary key default gen_random_uuid(),
  stock_id    uuid not null references public.stock(id) on delete cascade,
  cambio      integer not null,             -- +2 entra, -1 sale
  motivo      text not null check (motivo in ('alta','venta','ajuste')),
  pedido_id   uuid references public.pedidos(id) on delete set null,
  nota        text,
  creado_por  uuid references public.equipo(id),
  creado_en   timestamptz not null default now()
);

create index if not exists stock_mov_stock_idx on public.stock_movimientos (stock_id, creado_en desc);

alter table public.stock             enable row level security;
alter table public.stock_movimientos enable row level security;

drop policy if exists stock_todo on public.stock;
create policy stock_todo on public.stock for all to authenticated
  using ((select public.es_equipo())) with check ((select public.es_equipo()));
drop policy if exists stock_mov_lee on public.stock_movimientos;
create policy stock_mov_lee on public.stock_movimientos for select to authenticated
  using ((select public.es_equipo()));
drop policy if exists stock_mov_alta on public.stock_movimientos;
create policy stock_mov_alta on public.stock_movimientos for insert to authenticated
  with check ((select public.es_equipo()));

-- Mueve la cantidad de un mueble en stock de forma segura (dos personas
-- vendiendo la misma mesa a la vez no la dejan en negativo).
create or replace function public.stock_mover(
  p_stock    uuid,
  p_cambio   integer,
  p_motivo   text,
  p_pedido   uuid default null,
  p_nota     text default null
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_actual integer;
  v_quien  uuid;
begin
  if not public.es_equipo() then raise exception 'No autorizado'; end if;
  if p_cambio = 0 then raise exception 'La cantidad no puede ser cero'; end if;

  select cantidad into v_actual from public.stock where id = p_stock for update;
  if v_actual is null then raise exception 'Ese mueble ya no está en stock'; end if;
  if v_actual + p_cambio < 0 then
    raise exception 'Solo quedan % en stock', v_actual;
  end if;

  update public.stock set cantidad = v_actual + p_cambio where id = p_stock;

  v_quien := public.mi_equipo_id();

  insert into public.stock_movimientos (stock_id, cambio, motivo, pedido_id, nota, creado_por)
  values (p_stock, p_cambio, p_motivo, p_pedido, p_nota, v_quien);

  return v_actual + p_cambio;
end $$;

grant execute on function public.stock_mover(uuid, integer, text, uuid, text) to authenticated;
