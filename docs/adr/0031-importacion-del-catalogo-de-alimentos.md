# 0031 · Importación del catálogo de alimentos: un script que genera SQL idempotente, solo Open Food Facts por ahora

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.4 (plan §13, M4: «Script `import-catalog` (BEDCA/Open Food Facts, subconjunto ES) **tras verificar
  licencias** → staging»; aceptación: «Idempotente; atribución registrada»). Riesgo R14 del plan.

## Contexto

Hasta T4.3 el catálogo global de `foods` (filas con `owner_id` nulo) está vacío: el profesional solo ve lo que crea. El plan pide
cargar un subconjunto español de BEDCA y de Open Food Facts, pero antes hay que verificar sus licencias (R14). Se verificaron el
2026-12-04 (resumen y enlaces en `docs/legal/data-sources.md`): Open Food Facts es ODbL (atribución y compartir igual de la base
adaptada) y BEDCA exige autorización expresa de AESAN para un uso electrónico que no sea personal, educativo o no comercial.

## Decisión

1. **Solo Open Food Facts, por ahora.** BEDCA no se importa hasta tener la autorización de AESAN por escrito (la tiene que pedir el
   titular del proyecto). El código y la columna `source` están preparados, pero no hay adaptador.
2. **Un script que NO toca ninguna base de datos**: `npm run catalog:import -- --input <volcado.jsonl[.gz]> --out <carpeta>`
   (`scripts/import-catalog/`, TypeScript que ejecuta Node directamente, sin dependencias nuevas) lee el volcado que ya se tiene,
   filtra y escribe ficheros SQL de hasta 1000 alimentos. Quien administra la base los revisa y los ejecuta
   (`npx supabase db query -f …`; contra staging, con permiso expreso). No descarga nada, no necesita ninguna clave y el
   mismo comando sirve en local y en staging.
3. **SQL y no `upsert` de la API**: el índice único de `(source, source_ref)` es parcial (`where source_ref is not null`) y
   PostgREST no sabe nombrarlo en `on_conflict`; `INSERT … ON CONFLICT (source, source_ref) WHERE source_ref IS NOT NULL DO UPDATE`
   sí. Los datos van como JSON en un literal con dólares (`$foods$…$foods$`, sin escapar comillas); un texto que contenga la
   etiqueta se aparta. Repetir la carga no duplica y solo actualiza lo que cambió (`IS DISTINCT FROM`); no toca `archived_at`.
4. **Filtros que repiten las restricciones de la migración 004** (rangos, suma ≤ 101 g en centésimas, nombre visible de 1–200,
   marca ≤ 100, código de barras de 6–14 dígitos) más dos de calidad: producto vendido en España (`countries_tags` con
   `en:spain`) y kcal coherentes con 4·P + 4·C + 9·G con holgura. Lo dudoso se **descarta y se cuenta** (el informe lista cada
   motivo), no se arregla: un solo alimento fuera de rango abortaría el lote entero. Las kcal salen de `energy-kcal_100g`, o de los
   kJ entre 4,184. Se queda con el nombre en español si existe y con la primera marca.
5. **Atribución registrada** en tres sitios: `source = 'off'` y `source_ref` (código de barras) en cada fila; el pie de la lista de
   alimentos cita «© Open Food Facts contributors, licencia ODbL» mientras haya alguno en pantalla; y `docs/legal/data-sources.md`.

## Alternativas descartadas

- **Un script que escribe en Supabase con la clave secreta**: pone una clave de `service_role` en un script y en una máquina de
  desarrollo (regla 1 de `CLAUDE.md`); el SQL revisable evita las dos cosas.
- **Una migración con los datos**: las migraciones son esquema, no datos, y 100 000 filas ensuciarían el historial.
- **Descargar el volcado desde el script**: son varios GB y descargar ficheros requiere permiso expreso en este proyecto; se pasa
  la ruta de un fichero que ya se tenga.

## Consecuencias

- **No hay catálogo en ninguna base todavía.** El script está probado con datos de ejemplo (unitarias y de punta a punta, y el SQL
  generado se ejecutó dos veces contra la base local), pero **no contra un volcado real**: los nombres de campo salen de la
  documentación de Open Food Facts (`code`, `product_name[_es]`, `brands`, `countries_tags`, `nutriments.*_100g`) y el parser
  también acepta las columnas planas; la primera pasada con el fichero real (`--dry-run`) dirá cuántos se descartan y por qué, y los
  filtros se afinan ahí.
- **«Compartir igual»**: si servir el catálogo cuenta como uso público de una base adaptada, hay que poder ofrecerla bajo ODbL. El
  subconjunto es reproducible con el script y los filtros, que están en el repositorio. Se confirma con el abogado (T0.14 / T9.1).
- **Calidad**: Open Food Facts es colaborativa y de productos envasados; sin los alimentos frescos de BEDCA el catálogo cubrirá
  sobre todo marcas. Los profesionales siguen pudiendo crear alimentos propios (T4.3).
- Sin imágenes ni porciones (`food_portions`): fuera de alcance.
