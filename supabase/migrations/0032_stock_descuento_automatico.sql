-- =====================================================================
-- Spazio Design · Gestión · Stock que se descuenta solo con cada venta
-- Los muebles y partes marcados con «Se descuenta solo» (sillas y taburetes
-- Cesca, bases Asteroide y Helios, módulos…) bajan del stock cada vez que
-- entra una venta que los lleva: desde el formulario, desde Tienda Nube o
-- desde el asistente de IA.
--
-- Cómo se reconoce: el modelo del stock (o el producto, si no tiene modelo)
-- tiene que aparecer en el producto/modelo de la venta. Si el stock es una
-- silla o un taburete, la venta también tiene que serlo. Si tiene medidas,
-- las dos primeras (90x75, 100x70) tienen que coincidir. Las bases y
-- estructuras solo se descuentan si la venta trae medidas que coinciden.
-- Primero se descuenta el del mismo color, después el que no está en el
-- showroom y después el que tiene más unidades.
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- =====================================================================

alter table public.stock add column if not exists descuento_automatico boolean not null default false;

create or replace function public.stock_norm(t text) returns text
language sql immutable set search_path = public as $$
  select lower(trim(translate(coalesce(t, ''), 'ÁÉÍÓÚÜáéíóúü', 'AEIOUUaeiouu')))
$$;

-- "90x75", "100 x 70 x 40" → "90x75", "100x70"
create or replace function public.stock_dos_medidas(t text) returns text
language sql immutable set search_path = public as $$
  select case when m is null then null else m[1] || 'x' || m[2] end
  from (select regexp_match(coalesce(t, ''), '(\d+)\s*(?:cm)?\s*[x×X]\s*(\d+)') as m) s
$$;

create or replace function public.stock_descontar_venta(p_pedido uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_etapa  text;
  v_quien  uuid;
  it       record;
  s        record;
  v_texto  text;
  v_med    text;
  v_falta  integer;
  v_toma   integer;
  v_res    jsonb := '[]'::jsonb;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and not public.es_equipo() then
    raise exception 'No autorizado';
  end if;

  select etapa into v_etapa from public.pedidos where id = p_pedido;
  if v_etapa is null or v_etapa in ('entregado', 'cancelado') then return v_res; end if;
  -- Si ya se descontó (por «Vender» desde el stock o en una llamada anterior), no se repite.
  if exists (select 1 from public.stock_movimientos where pedido_id = p_pedido and motivo = 'venta') then
    return v_res;
  end if;

  v_quien := public.mi_equipo_id();

  for it in select * from public.pedido_items where pedido_id = p_pedido order by orden, creado_en loop
    v_falta := it.cantidad;
    v_texto := public.stock_norm(it.producto || ' ' || coalesce(it.modelo, ''));
    v_med   := public.stock_dos_medidas(it.medidas);

    for s in
      select st.*,
             split_part(public.stock_norm(st.producto), ' ', 1) in ('base', 'bases', 'estructura', 'estructuras') as es_base,
             public.stock_norm(st.producto || ' ' || coalesce(st.modelo, '') || ' ' || coalesce(st.notas, '')) as texto_stock
      from public.stock st
      where st.descuento_automatico
        and st.cantidad > 0
        and v_texto like '%' || public.stock_norm(coalesce(nullif(trim(st.modelo), ''), st.producto)) || '%'
      order by (coalesce(it.color, '') <> '' and public.stock_norm(st.color) = public.stock_norm(it.color)) desc,
               (st.ubicacion <> 'showroom') desc,
               st.cantidad desc,
               st.creado_en
      for update of st
    loop
      exit when v_falta <= 0;
      -- Silla / taburete / módulo…: el tipo de producto tiene que coincidir (las bases no).
      continue when not s.es_base and nullif(trim(s.modelo), '') is not null
        and v_texto not like '%' || left(split_part(public.stock_norm(s.producto), ' ', 1), 5) || '%';
      -- Medidas: si las dos tienen, coinciden; una base sin medidas en la venta no se toca.
      continue when public.stock_dos_medidas(s.medidas) is not null and v_med is not null
        and public.stock_dos_medidas(s.medidas) <> v_med;
      continue when s.es_base and public.stock_dos_medidas(s.medidas) is not null and v_med is null;
      -- Variantes con otra estructura (Helios con estante, Cesca cerrada) no usan esta.
      continue when v_texto like '%estante%' and s.texto_stock not like '%estante%';
      continue when v_texto like '%cerrad%' and s.texto_stock not like '%cerrad%';

      v_toma := least(v_falta, s.cantidad);
      update public.stock set cantidad = cantidad - v_toma where id = s.id;
      insert into public.stock_movimientos (stock_id, cambio, motivo, pedido_id, nota, creado_por)
      values (s.id, -v_toma, 'venta', p_pedido, 'Descuento automático al cargar la venta', v_quien);
      v_res := v_res || jsonb_build_object(
        'stock_id', s.id,
        'mueble', concat_ws(' ', s.producto, s.modelo, s.medidas),
        'cantidad', v_toma,
        'quedan', s.cantidad - v_toma
      );
      v_falta := v_falta - v_toma;
    end loop;
  end loop;

  return v_res;
end $$;

revoke all on function public.stock_descontar_venta(uuid) from public, anon;
grant execute on function public.stock_descontar_venta(uuid) to authenticated, service_role;

-- Lo cargado el 16/12/2026 en el depósito (sillas y taburetes Cesca, módulo) se descuenta solo.
update public.stock set descuento_automatico = true
where ubicacion = 'deposito' and notas like 'Costo $%';
