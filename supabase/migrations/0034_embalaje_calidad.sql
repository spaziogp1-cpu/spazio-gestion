-- =====================================================================
-- Spazio Design · Gestión · Embalaje y control de calidad
--
-- Quien arma y embala revisa cada mesa del pedido antes de que salga:
-- prueba armado, estabilidad y funcionamiento, registra las fallas y
-- confirma que quedó embalada. No hay pedidos nuevos: todo cuelga de
-- public.pedidos y public.pedido_items.
--
--  - controles_calidad: una fila por cada mesa a revisar (cada unidad de
--    cada producto del pedido: 2 sillas = 2 controles).
--  - fallas_calidad: cada problema encontrado, abierto hasta que alguien
--    lo resuelve. Las fotos van a la tabla archivos de siempre.
--  - embalaje_resumen: el estado real de cada pedido para administración.
--
-- Cuando todas las mesas quedan embaladas y no hay fallas abiertas, la app
-- pasa el pedido a la etapa "Embalada" (la que ya existe).
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Control por mesa
-- ---------------------------------------------------------------------
create table if not exists public.controles_calidad (
  id             uuid primary key default gen_random_uuid(),
  pedido_id      uuid not null references public.pedidos(id) on delete cascade,
  item_id        uuid not null references public.pedido_items(id) on delete cascade,
  unidad         integer not null default 1 check (unidad > 0),   -- 1, 2, 3… si el renglón tiene cantidad > 1
  estado         text not null default 'pendiente'
                   check (estado in ('pendiente','en_revision','con_falla','aprobada','embalada')),
  -- Resultado de cada punto del control: { "estabilidad": "ok", "vidrio": "falla", … }
  checks         jsonb not null default '{}'::jsonb,
  -- Puntos del embalaje tildados: { "esquineros": true, … }
  checks_embalaje jsonb not null default '{}'::jsonb,
  bultos         integer check (bultos is null or bultos > 0),
  observaciones  text,
  revisado_por   uuid references public.equipo(id),
  revisado_en    timestamptz,
  embalado_por   uuid references public.equipo(id),
  embalado_en    timestamptz,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (item_id, unidad)
);
create index if not exists controles_calidad_pedido on public.controles_calidad (pedido_id);
drop trigger if exists controles_calidad_actualizado on public.controles_calidad;
create trigger controles_calidad_actualizado before update on public.controles_calidad
  for each row execute function public.tocar_actualizado_en();

-- ---------------------------------------------------------------------
-- 2. Fallas
-- ---------------------------------------------------------------------
create table if not exists public.fallas_calidad (
  id            uuid primary key default gen_random_uuid(),
  pedido_id     uuid not null references public.pedidos(id) on delete cascade,
  control_id    uuid references public.controles_calidad(id) on delete cascade,
  categoria     text not null default 'otro'
                  check (categoria in ('vidrio','estructura','estabilidad','pegado','terminacion','medidas','faltante','otro')),
  descripcion   text not null check (length(trim(descripcion)) > 0),
  gravedad      text not null default 'media' check (gravedad in ('leve','media','grave')),
  estado        text not null default 'abierta' check (estado in ('abierta','resuelta')),
  resolucion    text,
  tarea_id      uuid references public.tareas(id) on delete set null,   -- tarea para quien vendió
  reportada_por uuid references public.equipo(id),
  resuelta_por  uuid references public.equipo(id),
  resuelta_en   timestamptz,
  creado_en     timestamptz not null default now()
);
create index if not exists fallas_calidad_pedido on public.fallas_calidad (pedido_id, estado);
create index if not exists fallas_calidad_control on public.fallas_calidad (control_id);

-- Fotos del control (embalaje terminado) y de cada falla, en la tabla de archivos de siempre.
alter table public.archivos add column if not exists control_id uuid references public.controles_calidad(id) on delete set null;
alter table public.archivos add column if not exists falla_id   uuid references public.fallas_calidad(id)   on delete set null;

-- Historial automático en la ficha del pedido: solo los cambios de estado
-- (aprobada, embalada, falla resuelta…), no cada tilde del control.
drop trigger if exists controles_calidad_historial on public.controles_calidad;
create trigger controles_calidad_historial after update of estado on public.controles_calidad
  for each row when (old.estado is distinct from new.estado)
  execute function public.registrar_cambios();
drop trigger if exists fallas_calidad_historial on public.fallas_calidad;
create trigger fallas_calidad_historial after insert or update of estado on public.fallas_calidad
  for each row execute function public.registrar_cambios();

-- Permisos: como el resto, todo el equipo ve y edita.
alter table public.controles_calidad enable row level security;
alter table public.fallas_calidad    enable row level security;
drop policy if exists controles_calidad_todo on public.controles_calidad;
create policy controles_calidad_todo on public.controles_calidad for all to authenticated
  using ((select public.es_equipo())) with check ((select public.es_equipo()));
drop policy if exists fallas_calidad_todo on public.fallas_calidad;
create policy fallas_calidad_todo on public.fallas_calidad for all to authenticated
  using ((select public.es_equipo())) with check ((select public.es_equipo()));

-- ---------------------------------------------------------------------
-- 3. Preparar los controles de un pedido
--    Crea un control por cada unidad de cada producto. Si se sacó un
--    producto o bajó la cantidad, borra los controles que sobran mientras
--    no se hayan empezado. Se puede llamar las veces que haga falta.
-- ---------------------------------------------------------------------
create or replace function public.embalaje_preparar(p_pedido uuid) returns integer
language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  if not public.es_equipo() then raise exception 'No tenés permiso'; end if;

  insert into public.controles_calidad (pedido_id, item_id, unidad)
  select i.pedido_id, i.id, u
  from public.pedido_items i
  cross join lateral generate_series(1, i.cantidad) u
  where i.pedido_id = p_pedido
  on conflict (item_id, unidad) do nothing;

  delete from public.controles_calidad c
  using public.pedido_items i
  where c.item_id = i.id and c.pedido_id = p_pedido
    and c.unidad > i.cantidad and c.estado = 'pendiente';

  select count(*) into n from public.controles_calidad where pedido_id = p_pedido;
  return n;
end $$;
grant execute on function public.embalaje_preparar(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Estado de embalaje por pedido (para la bandeja y administración)
-- ---------------------------------------------------------------------
create or replace view public.embalaje_resumen with (security_invoker = true) as
select
  p.id                                                         as pedido_id,
  coalesce(it.unidades, 0)                                     as unidades,
  coalesce(c.controles, 0)                                     as controles,
  coalesce(c.aprobadas, 0)                                     as aprobadas,      -- aprobadas o ya embaladas
  coalesce(c.embaladas, 0)                                     as embaladas,
  coalesce(c.en_curso, 0)                                      as en_curso,
  coalesce(f.abiertas, 0)                                      as fallas_abiertas,
  coalesce(f.graves, 0)                                        as fallas_graves,
  coalesce(f.total, 0)                                         as fallas_total,
  coalesce(c.bultos, 0)                                        as bultos,
  greatest(c.ultimo, f.ultimo)                                 as ultimo_movimiento,
  case
    when coalesce(f.abiertas, 0) > 0                                  then 'con_fallas'
    when coalesce(it.unidades, 0) > 0
         and coalesce(c.embaladas, 0) >= coalesce(it.unidades, 0)     then 'embalado'
    when coalesce(c.aprobadas, 0) + coalesce(c.en_curso, 0) > 0       then 'en_proceso'
    else 'sin_empezar'
  end                                                          as estado_control
from public.pedidos p
left join lateral (
  select sum(i.cantidad)::int as unidades from public.pedido_items i where i.pedido_id = p.id
) it on true
left join lateral (
  select count(*)::int                                                         as controles,
         count(*) filter (where cc.estado in ('aprobada','embalada'))::int     as aprobadas,
         count(*) filter (where cc.estado = 'embalada')::int                   as embaladas,
         count(*) filter (where cc.estado in ('en_revision','con_falla'))::int as en_curso,
         sum(coalesce(cc.bultos, 0)) filter (where cc.estado = 'embalada')::int as bultos,
         max(cc.actualizado_en)                                                as ultimo
  from public.controles_calidad cc where cc.pedido_id = p.id
) c on true
left join lateral (
  select count(*) filter (where fc.estado = 'abierta')::int                        as abiertas,
         count(*) filter (where fc.estado = 'abierta' and fc.gravedad = 'grave')::int as graves,
         count(*)::int                                                               as total,
         max(coalesce(fc.resuelta_en, fc.creado_en))                                 as ultimo
  from public.fallas_calidad fc where fc.pedido_id = p.id
) f on true;
grant select on public.embalaje_resumen to authenticated, service_role;
