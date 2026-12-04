-- T4.5 · Migración 016: catálogo de ejercicios (semilla) y su búsqueda.
--
--   1. Semilla: 62 ejercicios habituales del catálogo global (`owner_id` nulo, `source = 'seed'`). Nombres, grupo muscular y
--      material escritos para este proyecto (no vienen de ninguna base de datos de terceros: sin licencia que cumplir). Sin
--      instrucciones ni vídeo: no se inventa técnica de ejecución; el profesional enlaza un vídeo propio al crear el suyo.
--      Idempotente: `on conflict (source, source_ref) … do nothing` sobre el índice parcial de la migración 004.
--   2. `search_exercises(p_query, p_limit)`: como `search_foods` (ADR 0029), en dos capas (ADR 0012): `public` SECURITY INVOKER y
--      `private` SECURITY DEFINER con `search_path` vacío. Aplica a mano la visibilidad de `exercises_select_visible` (solo un
--      profesional; catálogo global y lo propio; jamás lo de otro) y no devuelve archivados. Un cliente o un usuario sin rol recibe
--      una lista vacía, no un error.
--
-- Cómo busca: sin tildes ni mayúsculas (`private.search_key`), por palabras en cualquier orden (hasta 8) y sobre el nombre MÁS el
-- grupo muscular («pecho» encuentra los ejercicios de pecho). Esa expresión no es la del índice trigram del nombre, así que la
-- consulta recorre el catálogo: con unos cientos de filas es instantáneo (a diferencia de `foods`, que tendrá decenas de miles).
-- Si el catálogo de ejercicios creciera de verdad, se indexa la expresión. `%`, `_` y `\` del texto se escapan. Texto vacío = los
-- primeros ejercicios visibles. Orden: primero los que EMPIEZAN por la primera palabra, luego lo propio, y por nombre. Tope 50
-- (máximo 100). No cuenta como intento del limitador (solo lee lo que la política ya deja leer).

insert into public.exercises (source, source_ref, name, muscle_group, equipment, locale)
select 'seed', v.source_ref, v.name, v.muscle_group, v.equipment, 'es-ES'
from (values
  ('seed-001', 'Press de banca con barra', 'Pecho', 'Barra'),
  ('seed-002', 'Press de banca inclinado con barra', 'Pecho', 'Barra'),
  ('seed-003', 'Press de banca con mancuernas', 'Pecho', 'Mancuernas'),
  ('seed-004', 'Press inclinado con mancuernas', 'Pecho', 'Mancuernas'),
  ('seed-005', 'Aperturas con mancuernas', 'Pecho', 'Mancuernas'),
  ('seed-006', 'Flexiones', 'Pecho', 'Peso corporal'),
  ('seed-007', 'Cruce de poleas', 'Pecho', 'Polea'),
  ('seed-008', 'Press de pecho en máquina', 'Pecho', 'Máquina'),
  ('seed-009', 'Dominadas', 'Espalda', 'Peso corporal'),
  ('seed-010', 'Jalón al pecho', 'Espalda', 'Polea'),
  ('seed-011', 'Remo con barra', 'Espalda', 'Barra'),
  ('seed-012', 'Remo con mancuerna a una mano', 'Espalda', 'Mancuernas'),
  ('seed-013', 'Remo en polea baja', 'Espalda', 'Polea'),
  ('seed-014', 'Peso muerto', 'Espalda', 'Barra'),
  ('seed-015', 'Remo en máquina', 'Espalda', 'Máquina'),
  ('seed-016', 'Pullover en polea', 'Espalda', 'Polea'),
  ('seed-017', 'Press militar con barra', 'Hombros', 'Barra'),
  ('seed-018', 'Press de hombros con mancuernas', 'Hombros', 'Mancuernas'),
  ('seed-019', 'Elevaciones laterales', 'Hombros', 'Mancuernas'),
  ('seed-020', 'Elevaciones frontales', 'Hombros', 'Mancuernas'),
  ('seed-021', 'Pájaros (elevaciones posteriores)', 'Hombros', 'Mancuernas'),
  ('seed-022', 'Face pull', 'Hombros', 'Polea'),
  ('seed-023', 'Remo al mentón', 'Hombros', 'Barra'),
  ('seed-024', 'Curl de bíceps con barra', 'Bíceps', 'Barra'),
  ('seed-025', 'Curl de bíceps con mancuernas', 'Bíceps', 'Mancuernas'),
  ('seed-026', 'Curl martillo', 'Bíceps', 'Mancuernas'),
  ('seed-027', 'Curl predicador', 'Bíceps', 'Barra'),
  ('seed-028', 'Curl en polea', 'Bíceps', 'Polea'),
  ('seed-029', 'Extensión de tríceps en polea', 'Tríceps', 'Polea'),
  ('seed-030', 'Press francés', 'Tríceps', 'Barra'),
  ('seed-031', 'Fondos en paralelas', 'Tríceps', 'Peso corporal'),
  ('seed-032', 'Patada de tríceps', 'Tríceps', 'Mancuernas'),
  ('seed-033', 'Fondos en banco', 'Tríceps', 'Banco'),
  ('seed-034', 'Sentadilla con barra', 'Cuádriceps', 'Barra'),
  ('seed-035', 'Sentadilla frontal', 'Cuádriceps', 'Barra'),
  ('seed-036', 'Prensa de piernas', 'Cuádriceps', 'Máquina'),
  ('seed-037', 'Extensión de cuádriceps', 'Cuádriceps', 'Máquina'),
  ('seed-038', 'Zancadas con mancuernas', 'Cuádriceps', 'Mancuernas'),
  ('seed-039', 'Sentadilla búlgara', 'Cuádriceps', 'Mancuernas'),
  ('seed-040', 'Sentadilla goblet', 'Cuádriceps', 'Mancuernas'),
  ('seed-041', 'Peso muerto rumano', 'Isquiotibiales', 'Barra'),
  ('seed-042', 'Curl femoral tumbado', 'Isquiotibiales', 'Máquina'),
  ('seed-043', 'Curl femoral sentado', 'Isquiotibiales', 'Máquina'),
  ('seed-044', 'Hip thrust con barra', 'Glúteos', 'Barra'),
  ('seed-045', 'Patada de glúteo en polea', 'Glúteos', 'Polea'),
  ('seed-046', 'Puente de glúteos', 'Glúteos', 'Peso corporal'),
  ('seed-047', 'Elevación de talones de pie', 'Gemelos', 'Máquina'),
  ('seed-048', 'Elevación de talones sentado', 'Gemelos', 'Máquina'),
  ('seed-049', 'Plancha', 'Abdomen', 'Peso corporal'),
  ('seed-050', 'Crunch abdominal', 'Abdomen', 'Peso corporal'),
  ('seed-051', 'Elevación de piernas', 'Abdomen', 'Peso corporal'),
  ('seed-052', 'Crunch en polea', 'Abdomen', 'Polea'),
  ('seed-053', 'Plancha lateral', 'Abdomen', 'Peso corporal'),
  ('seed-054', 'Rueda abdominal', 'Abdomen', 'Peso corporal'),
  ('seed-055', 'Carrera en cinta', 'Cardio', 'Cinta'),
  ('seed-056', 'Bicicleta estática', 'Cardio', 'Bicicleta'),
  ('seed-057', 'Elíptica', 'Cardio', 'Elíptica'),
  ('seed-058', 'Remo en ergómetro', 'Cardio', 'Máquina'),
  ('seed-059', 'Saltos a la comba', 'Cardio', 'Cuerda'),
  ('seed-060', 'Swing con kettlebell', 'Cuerpo completo', 'Kettlebell'),
  ('seed-061', 'Burpees', 'Cuerpo completo', 'Peso corporal'),
  ('seed-062', 'Clean y press', 'Cuerpo completo', 'Barra')
) as v (source_ref, name, muscle_group, equipment)
on conflict (source, source_ref) where source_ref is not null do nothing;

create function private.search_exercises(p_query text, p_limit integer)
returns table (
  id uuid,
  name text,
  muscle_group text,
  equipment text,
  instructions text,
  video_url text,
  source text,
  is_own boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_words text[];
  v_prefix text;
begin
  if private.my_role() is distinct from 'professional' then
    return;
  end if;

  select coalesce(array_agg(replace(replace(replace(u.w, '\', '\\'), '%', '\%'), '_', '\_') order by u.n), '{}')
  into v_words
  from (
    select t.w, t.n
    from unnest(regexp_split_to_array(btrim(private.search_key(left(coalesce(p_query, ''), 100))), '\s+'))
      with ordinality as t(w, n)
    where t.w <> ''
    order by t.n
    limit 8
  ) u;

  v_prefix := v_words[1];

  return query
  select e.id, e.name, e.muscle_group, e.equipment, e.instructions, e.video_url, e.source, e.owner_id is not null
  from public.exercises e
  where e.archived_at is null
    and (e.owner_id is null or e.owner_id = (select auth.uid()))
    and not exists (
      select 1 from unnest(v_words) as r(w)
      where private.search_key(e.name || ' ' || coalesce(e.muscle_group, '')) not like '%' || r.w || '%'
    )
  order by
    coalesce(private.search_key(e.name) like v_prefix || '%', false) desc,
    e.owner_id is not null desc,
    private.search_key(e.name),
    e.id
  limit v_limit;
end;
$$;
revoke all on function private.search_exercises(text, integer) from public, anon;
grant execute on function private.search_exercises(text, integer) to authenticated;

create function public.search_exercises(p_query text default '', p_limit integer default 50)
returns table (
  id uuid,
  name text,
  muscle_group text,
  equipment text,
  instructions text,
  video_url text,
  source text,
  is_own boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.search_exercises(p_query, p_limit);
$$;
revoke all on function public.search_exercises(text, integer) from public, anon;
grant execute on function public.search_exercises(text, integer) to authenticated;
comment on function public.search_exercises(text, integer) is
  'Ejercicios visibles del profesional (catálogo global y propios, sin archivados) que contienen todas las palabras del texto en el nombre o el grupo muscular, sin tildes ni mayúsculas: id, name, muscle_group, equipment, instructions, video_url, source, is_own. Empiezan antes los que arrancan por la primera palabra y los propios. Tope 50 (máximo 100).';
