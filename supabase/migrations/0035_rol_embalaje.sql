-- =====================================================================
-- Spazio Design · Gestión · Rol "embalaje"
-- Quien arma y embala entra con su propio usuario y solo ve la sección
-- Embalaje. Se crea desde Ajustes → Equipo, eligiendo el rol "Embalaje".
--
-- Se ejecuta una sola vez en Supabase → SQL Editor → "Run".
-- =====================================================================
alter table public.equipo drop constraint if exists equipo_rol_check;
alter table public.equipo add constraint equipo_rol_check
  check (rol in ('admin','equipo','vendedor','embalaje'));
