-- Gift cards: vencen a los 6 meses (antes 3). Las ya emitidas conservan su fecha.

create or replace function public.gc_vence(p_inicio date, p_meses integer default 6) returns date
language sql immutable as $$
  select (p_inicio + make_interval(months => p_meses))::date
$$;


create or replace function public.gc_emitir(p_solicitud uuid, p_acreditada date) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.gc_solicitudes%rowtype;
  v_alf text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_cod text;
  v_inicio date;
  v_vence date;
  v_card uuid;
  i integer;
  intento integer := 0;
begin
  if not public.es_admin() then raise exception 'Solo un admin puede confirmar pagos y emitir gift cards'; end if;
  if p_acreditada is null or p_acreditada > public.hoy_ar() then raise exception 'Poné la fecha en que se acreditó la transferencia'; end if;
  select * into s from public.gc_solicitudes where id = p_solicitud for update;
  if not found then raise exception 'No encontramos la solicitud'; end if;
  if s.estado = 'emitida' then raise exception 'Esta gift card ya se emitió'; end if;
  if s.estado = 'cancelada' then raise exception 'Esta solicitud está cancelada'; end if;

  loop
    intento := intento + 1;
    v_bytes := extensions.gen_random_bytes(8);
    v_cod := '';
    for i in 0..7 loop
      v_cod := v_cod || substr(v_alf, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.gift_cards where codigo_hash = public.gc_hash('SPZ' || v_cod));
    if intento > 5 then raise exception 'No se pudo generar el código, probá de nuevo'; end if;
  end loop;

  v_inicio := greatest(s.fecha_inicio, p_acreditada);
  v_vence := public.gc_vence(v_inicio, 6);

  insert into public.gift_cards (solicitud_id, codigo_hash, codigo_fin, monto_inicial, ocasion, para_nombre, para_email,
                                 para_telefono, de_nombre, dedicatoria, inicio, vence, acreditada_el, emitida_por)
  values (s.id, public.gc_hash('SPZ' || v_cod), right(v_cod, 4), s.monto, s.ocasion, s.para_nombre, s.para_email,
          s.para_telefono, s.de_nombre, s.dedicatoria, v_inicio, v_vence, p_acreditada, public.gc_miembro())
  returning id into v_card;

  insert into public.gift_card_movimientos (gift_card_id, tipo, monto, nota, clave, creado_por)
  values (v_card, 'emision', s.monto, 'GC-' || s.numero || ' · transferencia acreditada el ' || to_char(p_acreditada, 'DD/MM/YYYY'),
          'emision:' || s.id, public.gc_miembro());

  update public.gc_solicitudes set estado = 'emitida', gift_card_id = v_card, actualizado_en = now() where id = s.id;

  return jsonb_build_object('codigo', 'SPZ-' || left(v_cod, 4) || '-' || right(v_cod, 4), 'gift_card_id', v_card,
                            'inicio', v_inicio, 'vence', v_vence, 'monto', s.monto);
end $$;

