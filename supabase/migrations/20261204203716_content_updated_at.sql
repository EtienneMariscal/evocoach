-- T4.14 · Migración 019: `updated_at` de lo que se edita en un plan (control de concurrencia optimista, ADR 0041).
--
-- Hasta ahora una edición «gana el último»: si el profesional cambia la cantidad de un alimento en dos dispositivos, el segundo
-- guardado pisa el primero sin avisar. Aquí cada fila que se edita en su sitio lleva una marca (`updated_at`) que el cliente
-- devuelve al guardar (`... where id = x and updated_at = <la que leyó>`): si otro cambió la fila entretanto, esa marca ya no
-- coincide, no se toca nada y la app avisa y vuelve a leer. Con PostgREST basta un filtro más: no hace falta una RPC, y la
-- comparación es atómica (en READ COMMITTED, una escritura que espera el bloqueo vuelve a evaluar el filtro con la fila nueva).
--
-- `plans` ya tenía `updated_at` (con `private.set_updated_at`, 001). Se añade a las cuatro tablas hijas que se editan en su sitio:
-- `plan_days` (nombre del día), `diet_meals` (tipo y etiqueta), `diet_meal_items` (cantidad) y `routine_exercises` (series,
-- repeticiones, descanso, RPE y nota). Reordenar y duplicar ya se protegen solas (la RPC recibe la lista completa y responde
-- `conflict`), y quitar o añadir no pisa nada.
--
-- La marca solo cambia cuando cambia el CONTENIDO de la fila, no su `position`: reordenar o desplazar posiciones (las RPC de la
-- 017 y la 018) no debe invalidar la edición que alguien tiene a medias de otra comida o ejercicio. Es un cambio de columnas que
-- el cliente no escribe (no están en el GRANT de update): solo la mueve el trigger. Usa `clock_timestamp()` y no `now()`: dentro
-- de una misma transacción dos escrituras seguidas tienen marcas distintas (y se pueden probar).
--
-- Sin tablas nuevas: no hay RLS ni GRANT que añadir (el SELECT ya es de toda la tabla). Pruebas: 020_content_updated_at.test.sql.

-- 1. Función del trigger --------------------------------------------------------------------------------------------
create function private.set_content_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) - 'position' - 'updated_at') is distinct from (to_jsonb(old) - 'position' - 'updated_at') then
    new.updated_at := clock_timestamp();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;
revoke all on function private.set_content_updated_at() from public, anon, authenticated;

-- 2. Columna y trigger de cada tabla ----------------------------------------------------------------------------------
-- Los triggers de la 005 (`…_2_snapshot`) copian el nombre y los macros: el de `updated_at` va después (`…_3_…`) para ver la fila
-- ya completa.
alter table public.plan_days add column updated_at timestamptz not null default now();
create trigger plan_days_set_updated_at
before update on public.plan_days
for each row execute function private.set_content_updated_at();

alter table public.diet_meals add column updated_at timestamptz not null default now();
create trigger diet_meals_set_updated_at
before update on public.diet_meals
for each row execute function private.set_content_updated_at();

alter table public.diet_meal_items add column updated_at timestamptz not null default now();
create trigger diet_meal_items_3_set_updated_at
before update on public.diet_meal_items
for each row execute function private.set_content_updated_at();

alter table public.routine_exercises add column updated_at timestamptz not null default now();
create trigger routine_exercises_3_set_updated_at
before update on public.routine_exercises
for each row execute function private.set_content_updated_at();
