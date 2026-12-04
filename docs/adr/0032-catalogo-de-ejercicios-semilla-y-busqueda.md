# 0032 · Catálogo de ejercicios: semilla propia, la misma búsqueda `DEFINER` que los alimentos y ejercicios propios con enlace `https`

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.5 (plan §13, M4: «Catálogo de ejercicios: semilla + búsqueda + ejercicio propio»; aceptación: «Alta de
  ejercicio con URL `https` válida»). Es la segunda sección de la pestaña Biblioteca del profesional y la base del selector de
  ejercicios del constructor de rutinas (T4.12).

## Contexto

La migración 004 (T1.5) dejó la tabla `exercises` con todo lo que hace falta: dueño nulo para el catálogo global, `source`
(`seed` | `custom`), `video_url` con una restricción que solo admite `https`, columnas protegidas (`source` no se escribe desde la
app) y una política de lectura (`exercises_select_visible`) que solo deja ver el catálogo y lo propio a un profesional. No había
datos, ni búsqueda, ni pantalla. Esta tarea es el equivalente de T4.2 + T4.3 + T4.4 para ejercicios, mucho más pequeña porque el
catálogo es de unos cientos de filas, no de decenas de miles.

## Decisión

1. **Semilla propia (migración 016), sin fuente de terceros.** 62 ejercicios habituales (pecho, espalda, hombros, bíceps, tríceps,
   cuádriceps, isquiotibiales, glúteos, gemelos, abdomen, cardio y cuerpo completo) con nombre, grupo muscular y material, escritos
   para este proyecto: ninguna base de datos de ejercicios de terceros, así que **no hay licencia que cumplir ni atribución que
   mostrar** (a diferencia de Open Food Facts, ADR 0031). Cada fila lleva `source = 'seed'` y un `source_ref` estable
   (`seed-001`…`seed-062`), y la carga es idempotente (`on conflict (source, source_ref) … do nothing`, sobre el índice parcial de
   la 004). **Sin instrucciones ni vídeo**: no se inventa técnica de ejecución, que es contenido de salud; el profesional enlaza un
   vídeo suyo al crear su propio ejercicio. Si el catálogo debe crecer, es una migración nueva con las filas nuevas.
2. **RPC `search_exercises(p_query text default '', p_limit integer default 50)`**, con las dos capas de siempre (ADR 0012):
   `public.search_exercises` (`SECURITY INVOKER`, `EXECUTE` solo para `authenticated`) y `private.search_exercises`
   (`SECURITY DEFINER`, `search_path` vacío). Como `search_foods` (ADR 0029): visibilidad aplicada a mano (la de
   `exercises_select_visible`), lista vacía para un cliente o un usuario sin rol, archivados fuera, `%`, `_` y `\` escapados, por
   palabras en cualquier orden (hasta 8), primero los que empiezan por la primera palabra y luego lo propio, tope de 50 (máximo 100).
   Diferencias: busca en el **nombre más el grupo muscular** («pecho» encuentra los ejercicios de pecho) y **no usa el índice
   trigram** (la expresión nombre + grupo no es la del índice del nombre): recorre el catálogo, que con unos cientos de filas es
   instantáneo. Si el catálogo creciera de verdad, se indexa esa expresión en una migración nueva.
3. **Por qué una RPC y no una consulta directa**, si no usa el índice: para tener **un solo sitio** con las reglas de búsqueda
   (tildes, palabras, escape, orden, tope) iguales que las de los alimentos, probadas en pgTAP, y para no cambiar el repositorio el
   día que se indexe. Cuesta una función más; el repositorio de ejercicios es idéntico en forma al de alimentos.
4. **Alta y edición de un ejercicio propio, sin migración nueva.** Consultas directas bajo RLS (`exercisesRepository.create` /
   `update` / `get`), con las columnas que la 004 deja escribir y **sin `source`** (el valor por defecto es `custom`, y la columna
   no se puede escribir). El dueño es quien tiene sesión. Un `update` de un ejercicio que no es suyo (o no existe, o es del
   catálogo) no toca ninguna fila: `not_found`. Los del catálogo no se editan, ni por la lista (la fila no es pulsable) ni abriendo
   la ruta a mano (la pantalla lo dice).
5. **El enlace de vídeo exige `https`, igual que la base de datos.** `domain/exercise-form.ts` repite la restricción
   `exercises_video_url_https` con un esquema Zod: solo `https://`, dominio ASCII con al menos un punto, **sin `usuario@`** (nada de
   `https://youtube.com@otro.example`) ni barra invertida, puerto opcional y ruta de ASCII imprimible; hasta 500 caracteres. Un
   campo vacío es «sin vídeo» (`null`). La base de datos sigue siendo la que manda: si el esquema dejara pasar algo que ella
   rechaza, el servidor devuelve `validation` y el formulario lo avisa sin enseñar su mensaje (ADR 0018). Los límites de longitud
   cuentan **caracteres**, no unidades UTF-16, como `char_length`.
6. **App**: la feature `src/features/library/` gana `domain/exercise.ts` y `exercise-form.ts` → `data/exercises-repository.ts` →
   `hooks/use-exercise-search.ts`, `use-exercise.ts` → `ui/ExercisesScreen.tsx`, `ExerciseFormScreen.tsx`. Misma forma que los
   alimentos: clave `['library', cuenta, 'exercises', …]` (ADR 0023: una cuenta nunca ve la caché de otra), retraso de 250 ms,
   `placeholderData` solo de la misma cuenta, `staleTime` de 5 minutos e invalidación de toda la familia `exercises` al guardar
   (también si el guardado falla; sin devolver la promesa, para no retrasar el «volver»). Lo que ya compartían alimentos y
   ejercicios se extrajo: `data/execute.ts` (la llamada que traduce el error con `mapSupabaseError`) y `ui/FormParts.tsx` (cabecera
   y estados de carga/error de la edición).
7. **La pestaña Biblioteca ahora tiene dos secciones** (`LibraryScreen` en `ui/LibrarySections.tsx`): un selector de dos botones
   («Alimentos», «Ejercicios»; el de la sección actual va relleno **y además dice «seleccionado»**, el estado no va solo por
   color) que sustituye al título de cada lista. Cada sección es su pantalla de siempre; al cambiar de sección se pierde el texto
   del buscador (no es un estado que merezca guardarse). Plantillas (T4.15) y cuestionarios (T7.6) se sumarán al selector.
8. **Pruebas.** pgTAP `017_search_exercises.test.sql` (48 aserciones): la semilla (62 filas únicas, sin instrucciones ni vídeo,
   idempotente), estructura y permisos, visibilidad cruzada entre profesionales, cliente y sin rol (vacío), `anon` denegado,
   tildes y mayúsculas, varias palabras, búsqueda por grupo, escape, archivados, orden y topes. Como la semilla ahora existe en
   toda base de pruebas, los tres ficheros pgTAP anteriores que cuentan ejercicios (`004`, `005`, `080`) borran las filas `seed`
   al montar sus actores (`delete from public.exercises where source = 'seed'`): su cuenta sigue siendo la de lo que ellos crean.
   Jest: dominio del formulario, repositorio (`search`, `get`, `create`, `update`: llamada, forma de la fila, errores sin su
   mensaje), hooks (búsqueda, ficha, guardado e invalidación) y las pantallas (lista, búsqueda, edición, alta, URL `https`,
   catálogo de solo lectura, selector).

## Alternativas descartadas

- **Importar un catálogo de ejercicios de terceros** (p. ej. bases abiertas con imágenes y vídeos). Traen licencia, atribución y
  contenido de salud ajeno que habría que revisar; para la beta basta una semilla corta y que cada profesional cree los suyos.
  Si llega, será como T4.4: script reproducible y decisión de licencia por escrito.
- **Una semilla con instrucciones y vídeo.** Es contenido de salud que habría que redactar y revisar; un enlace mal puesto o una
  técnica mal descrita es un riesgo que la beta no necesita.
- **Consulta directa a `exercises` con `ilike`.** Funcionaría con unos cientos de filas, pero repetiría en el cliente las reglas
  de tildes, palabras y escape que ya están probadas en la RPC de alimentos, y habría que cambiarla al indexar.
- **Indexar ya la expresión nombre + grupo.** Un índice más que mantener para una tabla de unos cientos de filas: se hará cuando el
  número de ejercicios lo pida (hay una nota en la migración).
- **Validar la URL con `new URL()`.** Acepta `https://youtube.com@otro.example` (el navegador lo trata como usuario + dominio
  ajeno) y dominios sin punto; el patrón es más estricto que el analizador de URL a propósito, y es el mismo que el de la base.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack, teclado de URL): queda para la comprobación manual del hito M4.
- **No se pueden archivar ni borrar ejercicios propios**: la política de edición lo permitiría (`archived_at`), pero la pantalla
  aún no lo ofrece. Un ejercicio propio mal escrito se corrige editándolo.
- **La semilla no tiene instrucciones ni vídeo**; el ejercicio del catálogo se ve como nombre, grupo y material.
- **Un enlace de vídeo no se comprueba** (que exista, que sea de un sitio concreto): solo que sea `https` y esté bien formado. Es
  un enlace que el profesional pone para su cliente.
- La migración 016 está **aplicada en `staging-evocoach`** (16 migraciones, 62 ejercicios de semilla, las dos funciones), con el
  permiso permanente para migraciones. Un cambio en ella tras la revisión sería una migración nueva.
