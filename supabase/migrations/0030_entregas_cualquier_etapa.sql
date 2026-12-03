-- =====================================================================
-- Spazio Design · Gestión · Entregas desde cualquier etapa
-- Cualquier pedido activo que va por flete, expreso o a coordinar entra a
-- Entregas, esté Señado, En fabricación, Fabricado, Embalado o Coordinado.
-- (La opción vieja, "desde Embalada" o "desde Fabricada", sigue en Ajustes.)
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- =====================================================================

-- Nuevo valor 'todas' (y pasa a ser el de siempre).
insert into public.parametros (clave, valor, nota)
values ('entregas_etapa_despacho', 'todas', 'Etapa desde la que un pedido entra a Entregas: todas (cualquier etapa), lista (Fabricada) o embalada')
on conflict (clave) do update set valor = excluded.valor, nota = excluded.nota;

create or replace function public.entrega_etapas_despacho() returns text[]
language sql stable security definer set search_path = public as $$
  select case public.notif_param('entregas_etapa_despacho', 'todas')
    when 'lista' then array['lista','embalada','envio_coordinado']
    when 'embalada' then array['embalada','envio_coordinado']
    else array['senado','en_fabricacion','lista','embalada','envio_coordinado'] end
$$;

-- Al confirmar una ruta, solo pasa a "Envío coordinado" el pedido que ya está
-- hecho (Fabricada o Embalada). Si todavía está Señado o En fabricación, queda
-- en su etapa (así producción lo sigue viendo) y solo se agenda la fecha y hora.
create or replace function public.ruta_confirmar(p_ruta uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.rutas%rowtype;
  v_n integer;
begin
  if not public.es_equipo() then raise exception 'Sin permiso'; end if;
  select * into r from public.rutas where id = p_ruta for update;
  if not found then raise exception 'No se encontró la ruta'; end if;
  if r.estado <> 'propuesta' then raise exception 'La ruta ya no está en propuesta'; end if;
  if exists (select 1 from public.ruta_paradas rp join public.entregas e on e.id = rp.entrega_id
             where rp.ruta_id = p_ruta and e.estado <> 'lista') then
    raise exception 'Alguna entrega de la ruta cambió desde la propuesta: volvé a proponer';
  end if;
  if not exists (select 1 from public.ruta_paradas where ruta_id = p_ruta) then raise exception 'La ruta no tiene paradas'; end if;

  update public.rutas set estado = 'confirmada', confirmada_por = public.entrega_quien(), confirmada_en = now(),
    token = coalesce(token, left(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 24))
  where id = p_ruta;
  update public.entregas e set estado = 'confirmada', fecha_acordada = r.fecha
  from public.ruta_paradas rp where rp.ruta_id = p_ruta and rp.entrega_id = e.id;
  -- El pedido queda agendado con la hora estimada: así aparece en el calendario con su recordatorio.
  update public.pedidos p
     set etapa = case when p.etapa in ('lista', 'embalada') then 'envio_coordinado' else p.etapa end,
         fecha_entrega_programada = r.fecha, hora_entrega_programada = rp.llegada
  from public.ruta_paradas rp join public.entregas e on e.id = rp.entrega_id
  where rp.ruta_id = p_ruta and p.id = e.pedido_id and p.etapa not in ('entregado', 'cancelado');
  get diagnostics v_n = row_count;
  -- Las otras propuestas del día con estas entregas ya no valen.
  update public.rutas set desactualizada = true
  where fecha = r.fecha and estado = 'propuesta' and id <> p_ruta;
  return v_n;
end $$;

revoke all on function public.ruta_confirmar(uuid) from public, anon;
grant execute on function public.ruta_confirmar(uuid) to authenticated;

-- Pedidos activos que todavía no tienen entrega: se crean ahora.
select count(public.entrega_crear(p.id)) as entregas_creadas
from public.pedidos p
where p.envio in ('flete','coordinar','expreso') and p.etapa = any (public.entrega_etapas_despacho());
