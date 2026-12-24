-- =====================================================================
-- Spazio Design · Gestión · Ingresos y egresos
--
-- Sección privada: SOLO la ven las personas de finanzas_accesos (Teo y Agui).
-- Ni siquiera otro administrador entra: el permiso no depende del rol, y la
-- lista de accesos no se puede cambiar desde la app, solo desde acá (SQL).
--
-- Los movimientos van y vienen con la planilla Huber ("Cobros Negocio" y
-- "Gastos Negocio"). No usan el historial general (tabla eventos) ni el
-- bucket "archivos", porque esos los ve todo el equipo.
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- Si no encuentra exactamente a dos personas, se frena sin cambiar nada.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Quién puede entrar
-- ---------------------------------------------------------------------
create table if not exists public.finanzas_accesos (
  equipo_id uuid primary key references public.equipo(id) on delete cascade,
  creado_en timestamptz not null default now()
);

insert into public.finanzas_accesos (equipo_id)
select id from public.equipo
where activo
  and (lower(trim(nombre)) in ('teo', 'agui', 'agustina')
       or lower(trim(coalesce(alias_planilla, ''))) in ('teo', 'agui'))
on conflict do nothing;

do $$
declare n integer;
begin
  select count(*) into n from public.finanzas_accesos;
  if n <> 2 then
    raise exception 'Se esperaban 2 personas con acceso (Teo y Agui) y se encontraron %. No se cambió nada: revisá los nombres en Ajustes → Equipo.', n;
  end if;
end $$;

create or replace function public.puede_finanzas() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.finanzas_accesos a
    join public.equipo e on e.id = a.equipo_id
    where e.activo and lower(e.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;
revoke all on function public.puede_finanzas() from public, anon;
grant execute on function public.puede_finanzas() to authenticated, service_role;

alter table public.finanzas_accesos enable row level security;
drop policy if exists finanzas_accesos_lee on public.finanzas_accesos;
create policy finanzas_accesos_lee on public.finanzas_accesos for select to authenticated
  using ((select public.puede_finanzas()));

-- ---------------------------------------------------------------------
-- 2. Movimientos
-- ---------------------------------------------------------------------
create table if not exists public.finanzas_movimientos (
  id             uuid primary key default gen_random_uuid(),
  tipo           text not null check (tipo in ('ingreso', 'egreso')),
  -- Pueden faltar datos en lo que viene de la planilla; lo que se carga en la app va completo.
  fecha          date,
  categoria      text,
  proveedor      text,
  medio          text,
  monto          numeric(14,2),
  descripcion    text,
  nota           text,                    -- "Columna 1" de Huber
  adjunto_ruta   text,
  adjunto_nombre text,
  origen         text not null default 'app' check (origen in ('app', 'claude', 'planilla')),
  -- Sincronización con Huber
  planilla_id    text,                    -- en qué planilla está la fila
  fila           integer,                 -- última fila conocida
  en_planilla    jsonb,                   -- lo último que se vio o se escribió en esa fila
  pendiente      boolean not null default true,   -- falta llevar un cambio a Huber
  borrado_en     timestamptz,
  creado_por     uuid references public.equipo(id),
  actualizado_por uuid references public.equipo(id),
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists finanzas_mov_fecha on public.finanzas_movimientos (fecha) where borrado_en is null;
create index if not exists finanzas_mov_pendiente on public.finanzas_movimientos (tipo) where pendiente;

drop trigger if exists finanzas_mov_actualizado on public.finanzas_movimientos;
create trigger finanzas_mov_actualizado before update on public.finanzas_movimientos
  for each row execute function public.tocar_actualizado_en();

alter table public.finanzas_movimientos enable row level security;
drop policy if exists finanzas_mov_todo on public.finanzas_movimientos;
create policy finanzas_mov_todo on public.finanzas_movimientos for all to authenticated
  using ((select public.puede_finanzas())) with check ((select public.puede_finanzas()));

-- Totales por mes y categoría.
create or replace view public.finanzas_mensual with (security_invoker = true) as
select to_char(fecha, 'YYYY-MM') as mes, tipo, categoria,
       coalesce(sum(monto), 0)   as total,
       count(*)                  as cantidad
from public.finanzas_movimientos
where borrado_en is null and fecha is not null
group by 1, 2, 3;

-- ---------------------------------------------------------------------
-- 3. Conexión con la planilla Huber (el link se pega en la app)
-- ---------------------------------------------------------------------
create table if not exists public.finanzas_config (
  id              integer primary key default 1 check (id = 1),
  planilla_id     text,
  bloqueado_hasta timestamptz not null default '2000-01-01',
  ultimo_ok       timestamptz,
  ultimo_error    text
);
insert into public.finanzas_config (id) values (1) on conflict do nothing;
alter table public.finanzas_config enable row level security;
drop policy if exists finanzas_config_lee on public.finanzas_config;
create policy finanzas_config_lee on public.finanzas_config for select to authenticated
  using ((select public.puede_finanzas()));
drop policy if exists finanzas_config_edita on public.finanzas_config;
create policy finanzas_config_edita on public.finanzas_config for update to authenticated
  using ((select public.puede_finanzas())) with check ((select public.puede_finanzas()));

-- Por las dudas: nada de esto es accesible sin haber entrado a la app.
revoke all on public.finanzas_accesos, public.finanzas_movimientos, public.finanzas_mensual, public.finanzas_config from anon;

-- ---------------------------------------------------------------------
-- 4. Comprobantes: bucket privado propio
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('finanzas', 'finanzas', false, 20971520)
on conflict (id) do nothing;
drop policy if exists finanzas_storage_lee on storage.objects;
create policy finanzas_storage_lee on storage.objects for select to authenticated
  using (bucket_id = 'finanzas' and public.puede_finanzas());
drop policy if exists finanzas_storage_sube on storage.objects;
create policy finanzas_storage_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'finanzas' and public.puede_finanzas());
drop policy if exists finanzas_storage_borra on storage.objects;
create policy finanzas_storage_borra on storage.objects for delete to authenticated
  using (bucket_id = 'finanzas' and public.puede_finanzas());

commit;

-- Para verificar: tienen que aparecer solo Teo y Agui.
select e.nombre, e.email from public.finanzas_accesos a join public.equipo e on e.id = a.equipo_id;
