-- =====================================================================
-- Spazio Design · Gestión · Entregas sin filtros
--  - Todo pedido activo (no entregado ni cancelado) entra a Entregas, sea
--    cual sea la etapa y la forma de envío (flete, expreso, a coordinar o
--    retira). Lo único que hace falta es una dirección.
--  - Una entrega queda "Lista para planificar" apenas tiene dirección y
--    ubicación en el mapa. Lo demás (teléfono, fecha, franja, expreso…)
--    se sigue mostrando como aviso, pero no la frena.
--  - Si al pedido o al cliente le cargan la dirección después, la entrega
--    se crea en ese momento. La app la ubica sola en el mapa.
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run". Necesita la 0030.
-- =====================================================================

-- Dirección que va a la entrega: la del pedido o, si no tiene, la del cliente.
create or replace function public.entrega_direccion(p_pedido uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(p.direccion_entrega), ''), nullif(trim(c.direccion), ''))
  from public.pedidos p left join public.clientes c on c.id = p.cliente_id
  where p.id = p_pedido
$$;

-- Crea la entrega de un pedido activo con dirección (o que va por expreso) si no tiene una abierta.
create or replace function public.entrega_crear(p_pedido uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p public.pedidos%rowtype;
  c public.clientes%rowtype;
  v_dir text;
  v_id uuid;
begin
  select * into p from public.pedidos where id = p_pedido;
  if not found or p.etapa in ('entregado', 'cancelado') then return null; end if;
  v_dir := public.entrega_direccion(p.id);
  if p.envio is distinct from 'expreso' and v_dir is null then return null; end if;
  if exists (select 1 from public.entregas where pedido_id = p_pedido and estado not in ('no_entregada','cancelada')) then return null; end if;
  select * into c from public.clientes where id = p.cliente_id;
  insert into public.entregas (pedido_id, intento, tipo, direccion, localidad, codigo_postal, recibe_nombre, recibe_telefono, fecha_acordada)
  values (p.id,
          (select count(*) + 1 from public.entregas where pedido_id = p.id),
          case when p.envio = 'expreso' then 'expreso' else 'cliente' end,
          case when p.envio = 'expreso' then null else v_dir end,
          case when p.envio = 'expreso' then null else c.localidad end,
          case when p.envio = 'expreso' then null else c.codigo_postal end,
          c.nombre, c.telefono, p.fecha_entrega_programada)
  returning id into v_id;
  return v_id;
end $$;

-- Cambios del pedido: solo se cancela la entrega si se cancela el pedido.
create or replace function public.entrega_desde_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e public.entregas%rowtype;
begin
  select * into e from public.entregas
  where pedido_id = new.id and estado not in ('entregada','no_entregada','cancelada') limit 1;

  if e.id is not null then
    if new.etapa = 'entregado' then
      update public.entregas set estado = 'entregada' where id = e.id;
      return new;
    end if;
    if new.etapa = 'cancelado' then
      update public.entregas set estado = 'cancelada', notas = concat_ws(E'\n', nullif(notas, ''), 'Se canceló el pedido') where id = e.id;
      insert into public.entrega_eventos (entrega_id, tipo, detalle, por_texto) values (e.id, 'cancelada', 'Se canceló el pedido', 'Sistema');
      return new;
    end if;
    -- Cambios del pedido que tocan la entrega (solo si todavía no está en una ruta).
    if e.estado in ('revisar', 'lista') then
      if tg_op = 'UPDATE' and new.direccion_entrega is distinct from old.direccion_entrega and e.tipo = 'cliente'
         and nullif(trim(new.direccion_entrega), '') is not null then
        update public.entregas set direccion = trim(new.direccion_entrega) where id = e.id;
        insert into public.entrega_eventos (entrega_id, tipo, detalle, por_texto) values (e.id, 'cambio', 'Cambió la dirección en el pedido', 'Sistema');
      end if;
      if tg_op = 'UPDATE' and new.fecha_entrega_programada is distinct from old.fecha_entrega_programada
         and (e.fecha_acordada is null or e.fecha_acordada = old.fecha_entrega_programada) then
        update public.entregas set fecha_acordada = new.fecha_entrega_programada where id = e.id;
      end if;
      if tg_op = 'UPDATE' and new.envio is distinct from old.envio and (new.envio = 'expreso') <> (e.tipo = 'expreso') then
        update public.entregas set tipo = case when new.envio = 'expreso' then 'expreso' else 'cliente' end where id = e.id;
      end if;
    end if;
    return new;
  end if;

  perform public.entrega_crear(new.id);
  return new;
end $$;

-- Si le cargan o cambian la dirección al cliente: se crean las entregas que faltaban
-- y se actualizan las abiertas cuyo pedido no tiene una dirección propia.
create or replace function public.entrega_desde_cliente() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if (new.direccion, new.localidad, new.codigo_postal) is not distinct from (old.direccion, old.localidad, old.codigo_postal) then return new; end if;
  update public.entregas e
     set direccion = nullif(trim(new.direccion), ''), localidad = new.localidad, codigo_postal = new.codigo_postal
  from public.pedidos pe
  where e.pedido_id = pe.id and pe.cliente_id = new.id and e.estado in ('revisar', 'lista') and e.tipo = 'cliente'
    and nullif(trim(pe.direccion_entrega), '') is null and nullif(trim(new.direccion), '') is not null;
  for p in select id from public.pedidos where cliente_id = new.id and etapa not in ('entregado', 'cancelado') loop
    perform public.entrega_crear(p.id);
  end loop;
  return new;
end $$;
drop trigger if exists clientes_entrega on public.clientes;
create trigger clientes_entrega after update of direccion, localidad, codigo_postal on public.clientes
  for each row execute function public.entrega_desde_cliente();

-- Lista para planificar = tiene dirección y está ubicada en el mapa. Lo demás son avisos.
create or replace function public.entrega_completar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t jsonb;
  m text[] := '{}';
  v_frena boolean := false;
  v_envio text;
  v_piso integer;
  v_alta boolean;
begin
  -- Si cambió la dirección y no se mandó una ubicación nueva, la anterior ya no vale.
  if tg_op = 'UPDATE'
     and (new.direccion, new.localidad, new.codigo_postal) is distinct from (old.direccion, old.localidad, old.codigo_postal)
     and new.lat is not distinct from old.lat then
    new.lat := null; new.lng := null; new.place_id := null; new.direccion_google := null;
    new.precision := null; new.ubicacion_confirmada := false;
  end if;

  begin
    t := public.notif_param('entregas_tiempos', '{}')::jsonb;
  exception when others then
    t := '{}';
  end;
  new.unidades := coalesce(new.unidades_manual, public.entrega_unidades(new.pedido_id));
  v_piso := coalesce((regexp_match(coalesce(new.piso_depto, ''), '(\d+)'))[1]::integer, 0);
  new.minutos := round(coalesce((t ->> 'base')::numeric, 15)
                 + coalesce((t ->> 'por_unidad')::numeric, 10) * new.unidades
                 + case when coalesce(new.ascensor, 'no_sabe') <> 'si' then coalesce((t ->> 'por_piso')::numeric, 5) * least(v_piso, 20) else 0 end
                 + case when new.instalacion then coalesce((t ->> 'instalacion')::numeric, 20) else 0 end);
  select exists (select 1 from public.pedido_items i where i.pedido_id = new.pedido_id and lower(i.producto) = 'mesa alta') into v_alta;
  new.personas := coalesce(new.personas_manual,
                    case when new.instalacion or new.ayuda_descarga or v_alta or new.unidades >= 2 then 2 else 1 end);

  -- Lo único que frena: sin dirección o sin ubicación en el mapa.
  if coalesce(trim(new.direccion), '') = '' then
    v_frena := true;
    m := m || (case when new.tipo = 'expreso' then 'Falta la dirección de la sucursal del expreso' else 'Falta la dirección' end)::text;
  elsif new.lat is null then
    v_frena := true;
    m := m || (case when new.precision = 'no_encontrada' then 'Google no encontró la dirección: corregila o pegá las coordenadas' else 'Ubicándola en el mapa…' end)::text;
  elsif new.precision <> 'exacta' and not new.ubicacion_confirmada then
    m := m || 'Google la ubicó de forma aproximada: conviene revisarla en el mapa'::text;
  end if;

  -- Avisos (no frenan).
  select envio into v_envio from public.pedidos where id = new.pedido_id;
  if new.tipo = 'expreso' and coalesce(trim(new.expreso_nombre), '') = '' then m := m || 'Falta qué expreso eligió el cliente'::text; end if;
  if new.tipo = 'cliente' and length(regexp_replace(coalesce(new.recibe_telefono, ''), '\D', '', 'g')) < 8 then
    m := m || 'Falta el teléfono de quien recibe'::text;
  end if;
  if new.fecha_acordada is null then m := m || 'Sin fecha acordada'::text; end if;
  if (new.franja_desde is null) <> (new.franja_hasta is null) then
    m := m || 'Completá la franja (desde y hasta) o dejala vacía'::text;
  elsif new.franja_hasta <= new.franja_desde then
    m := m || 'La franja horaria termina antes de empezar'::text;
  end if;
  new.motivos := m;

  if new.estado in ('revisar', 'lista') then
    new.estado := case when v_frena then 'revisar' else 'lista' end;
  end if;
  if new.estado in ('entregada', 'no_entregada', 'cancelada') and new.cerrada_en is null then new.cerrada_en := now(); end if;
  return new;
end $$;

-- Pedidos activos con dirección que todavía no tienen entrega: se crean ahora.
select count(public.entrega_crear(p.id)) as entregas_creadas
from public.pedidos p
where p.etapa not in ('entregado', 'cancelado');

-- Se recalculan las abiertas con las reglas nuevas.
select public.entregas_recalcular() as recalculadas;
