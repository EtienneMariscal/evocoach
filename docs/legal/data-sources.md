# Fuentes de datos de terceros (catálogos de alimentos y ejercicios)

> Verificado el 2026-12-04 leyendo las condiciones publicadas de cada fuente (plan §14 R14 y §17.1). **Es una lectura técnica, no
> asesoría jurídica**: la conclusión sobre Open Food Facts (copia derivada y «compartir igual») se lleva a la consulta con el
> abogado (T0.14 / T9.1) antes de abrir la beta a profesionales reales.

## Cómo queda registrada la procedencia

Cada alimento del catálogo global lleva `source` (`off` | `bedca`) y `source_ref` (su identificador en la fuente: el código de
barras en Open Food Facts), y `foods` tiene un índice único `(source, source_ref)`. Con eso se puede saber de dónde sale cada
fila, repetir la carga sin duplicar y retirar una fuente entera (`delete from public.foods where source = 'off'`) si hiciera
falta. La pantalla Alimentos cita la fuente mientras haya alguno de Open Food Facts en la lista.

## Open Food Facts (`off`)

| Aspecto            | Qué dice la fuente                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Licencia           | Base de datos bajo **ODbL**; su contenido bajo **DbCL**; las imágenes bajo CC BY-SA ([wiki: ODBL License](https://wiki.openfoodfacts.org/ODBL_License))             |
| Atribución         | Citar la fuente donde se usan los datos; el proyecto propone «© Open Food Facts contributors»                                                                       |
| Compartir igual    | Una versión adaptada de la base, usada públicamente, debe ofrecerse también bajo ODbL                                                                               |
| Avisos             | Dejar claro a terceros la licencia de la base y conservar los avisos originales                                                                                     |

**Decisión (ADR 0031): se importa, con estas condiciones.**

- La atribución está en la app (pie de la lista de alimentos) y en este documento.
- No se importan imágenes (son CC BY-SA, otro régimen).
- El subconjunto importado es **reproducible**: sale de un volcado público con `npm run catalog:import` y filtros fijos en
  `scripts/import-catalog/off.ts`. Si hubiera que ofrecer la base derivada bajo ODbL, se publica ese script, los filtros y los
  ficheros SQL generados.
- Los alimentos propios de los profesionales (`custom`) no se mezclan con los de Open Food Facts: son otra fila con otro
  `source`, y la ODbL no se aplica a lo que escribe cada profesional.
- **Pendiente de confirmar con el abogado:** si servir el catálogo importado a través de la app cuenta como «uso público de una
  base adaptada» (compartir igual) o solo como «obra producida» (solo atribución).

## BEDCA (`bedca`)

| Aspecto            | Qué dicen sus condiciones de uso ([UsoBD.pdf](https://www.bedca.net/bdpub/UsoBD.pdf), versión 1.0 de 2010)                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reproducción       | No se puede reproducir sin citar la fuente original, ni modificar ni alterar su significado                                                                        |
| Uso electrónico    | Fuera del uso personal, educativo o no comercial, la reproducción o el uso en formato electrónico necesita **autorización expresa** de AESAN/BEDCA                |
| Licencia abierta   | No se ha encontrado ninguna (ni Creative Commons ni cláusula de reutilización comercial)                                                                           |

**Decisión: NO se importa BEDCA todavía.** Hace falta pedir la autorización a AESAN/BEDCA (los datos de contacto están en el
propio documento de condiciones) y guardar la respuesta fuera del repositorio, anotando aquí la fecha. Hasta entonces no hay
adaptador de BEDCA: la columna `source` ya admite `bedca`, y añadirlo será otra tarea pequeña.

## Ejercicios

**Sin fuente de terceros (ADR 0032).** La semilla de 62 ejercicios (migración 016) está escrita para este proyecto: nombre,
grupo muscular y material de ejercicios habituales, sin copiar ninguna base de datos de ejercicios, sus descripciones, imágenes ni
vídeos. No hay licencia que cumplir ni atribución que mostrar. Cada fila lleva `source = 'seed'` y `source_ref = 'seed-NNN'`, así
que se puede retirar o reemplazar entera (`delete from public.exercises where source = 'seed'`) sin tocar lo que crean los
profesionales (`custom`). **No lleva instrucciones de ejecución ni enlaces a vídeo**: es contenido de salud que no se inventa;
el profesional enlaza el suyo (solo `https`).

Si algún día se importa un catálogo de ejercicios de terceros, se hace como el de alimentos: script reproducible y decisión de
licencia por escrito en este documento antes de cargar nada.
