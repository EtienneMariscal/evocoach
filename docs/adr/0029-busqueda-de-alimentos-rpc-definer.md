# 0029 · Búsqueda de alimentos: una RPC `SECURITY DEFINER` para que el índice trabaje y una pantalla con retraso y tope

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.2 (plan §13, M4: «Repos de alimentos + búsqueda + pantalla Alimentos»; aceptación: «Búsqueda tolerante a
  acentos»). Primera pantalla de la pestaña Biblioteca del profesional.

## Contexto

La migración 004 (T1.5) dejó el catálogo `foods` con un índice GIN trigram sobre `private.search_key(name)` (`unaccent` + minúsculas)
y avisó de que **bajo RLS el planificador no lo usa**: los operadores de texto no son `leakproof`, así que Postgres evalúa la
política de lectura (`foods_select_visible`) antes que el filtro del usuario y recorre la tabla entera. Una consulta directa
`from('foods').ilike(…)` funcionaría con las decenas de filas de la beta, pero el catálogo de T4.4 (BEDCA y Open Food Facts, miles de
filas) la haría lenta justo en la pantalla que más se usa al montar una dieta (el selector de T4.9 reutiliza esta búsqueda).

Medido en local con 20 000 alimentos (BD de pruebas, `explain analyze`):

| Forma | Tiempo | Índice |
|---|---|---|
| `search_foods` (DEFINER, visibilidad a mano) | **2,7 ms** | sí |
| Misma búsqueda directa a `foods` bajo RLS | 70 ms | no |
| Misma búsqueda con la función sin índice (`unaccent` sin la expresión del índice) | 72 ms | no |

El presupuesto del plan §8.1 es p95 < 400 ms en servidor: la consulta directa lo cumple hoy y dejaría de cumplirlo con el catálogo.

## Decisión

1. **Migración 015: RPC `search_foods(p_query text default '', p_limit integer default 50)`**, con las dos capas de siempre (ADR 0012):
   `public.search_foods` (`SECURITY INVOKER`, una sola sentencia, `EXECUTE` solo para `authenticated`) y `private.search_foods`
   (`SECURITY DEFINER`, `search_path` vacío). Sin tablas nuevas, sin cambios de políticas: la RPC aplica a mano **la misma
   visibilidad que `foods_select_visible`** (solo un profesional; el catálogo global y lo suyo, jamás lo de otro profesional) y deja
   que el índice trabaje. Un cliente o un usuario sin rol recibe una lista vacía, no un error: no hay nada que decirle.
2. **Cómo busca**: sin tildes ni mayúsculas (`search_key` en los dos lados, la misma expresión que el índice); por **palabras en
   cualquier orden** («pechuga pollo» encuentra «Pollo, pechuga»; hasta 8, la más larga guía el índice y las demás filtran); `%`, `_`
   y `\` del texto se escapan («100%» busca ese texto); los archivados no salen; un texto vacío lista los primeros alimentos
   visibles (el modo «navegar»). Busca en el **nombre**: la marca no está en el índice.
3. **Orden y tope**: primero los que **empiezan** por la primera palabra, luego los propios antes que los del catálogo, y a igualdad
   por nombre sin tildes (y por `id`, para que el orden sea determinista). Tope de 50 por defecto y 100 como máximo (se acota dentro
   de la función: un `p_limit` ajeno no puede pedir toda la tabla).
4. **Sin paginación.** Si llegan 50, la pantalla avisa («Hay más alimentos: escribe más letras para afinar la búsqueda») y la persona
   afina el texto. Con un catálogo de miles de filas, una palabra más reduce los resultados mucho antes de que un scroll infinito
   compense; la paginación por claves añadiría estado (cursor por consulta) a cambio de poco. Se revisará si el uso real la pide.
5. **Pruebas pgTAP `016_search_foods.test.sql` (60 aserciones)**: estructura y permisos (`anon` no ejecuta, `EXECUTE` solo
   `authenticated`, `search_path` fijado, `STABLE`), visibilidad cruzada (un profesional no ve lo de otro; un cliente y un usuario sin
   rol, nada; `anon`, denegado), tildes y mayúsculas en los dos sentidos (incluida la `ñ`), varias palabras, escape de `%`, `_` y `\`,
   archivados, orden y desempate, y los topes (mínimo 1, máximo 100, nulo = 50). Se comprobó con 19 mutaciones de la función (quitar el
   `unaccent`, la visibilidad, el escape, el tope…): las 19 hacen fallar alguna aserción.
6. **App: nueva feature `src/features/library/`** (`domain/food.ts` → `data/foods-repository.ts` → `hooks/use-food-search.ts` →
   `ui/FoodsScreen.tsx`):
   - `foodsRepository.search(query, limit)` llama a la RPC con el texto **normalizado** (`normalizeFoodQuery`: sin espacios de más y
     con el tope de 100 caracteres que mira la RPC), valida cada fila con Zod (`source` es un enum cerrado: `bedca`, `off`, `custom`;
     `brand` y `fiber_100g` son nulables: los tipos generados de una RPC no distinguen la nulabilidad de lo que devuelve) y traduce
     los fallos con `mapSupabaseError` (nunca el mensaje del servidor). Una fila con forma inesperada es `unknown`, no una lista a medias.
   - `Food` usa los nombres de macros de `plans/domain/nutrition` (`kcal`, `proteinG`, `carbsG`, `fatG`, `fiberG`): ya vale como
     alimento para `itemMacros` cuando el constructor de dietas (T4.9) lo pida.
   - `useFoodSearch(texto)`: clave `['library', cuenta, 'foods', 'search', texto normalizado]` (ADR 0023: «pollo » y «pollo» comparten
     caché y una cuenta nunca ve la caché de otra), `staleTime` de 5 minutos (el catálogo casi no cambia) y
     `placeholderData` que conserva la lista anterior **solo si es de la misma cuenta**: al teclear la lista no parpadea vacía, y
     lo de otra cuenta no se enseña ni un instante.
   - **Retraso de 250 ms** (plan §8.1) en `core/hooks/use-debounced-value.ts`, genérico. Los valores se pintan con
     `core/utils/format-number.ts` (`formatDecimal`, `es-ES`: coma decimal, sin agrupar los miles de cuatro cifras). Solo es para
     MOSTRAR: leer lo que escribe la persona («72,5») es `parseDecimal` y llega con T4.3.
   - `FoodsScreen` (`FlashList` como `ClientsScreen`): buscador, contador (o «Buscando…» mientras se espera la respuesta de un texto
     nuevo), una fila por alimento con el nombre (y la marca) y sus macros **por 100 g** con palabras completas (no «P/C/G»: un lector
     de pantalla las leería sueltas), la etiqueta «Propio» (texto, no solo color) en los del profesional, el aviso de «hay más» y los
     estados de carga, vacío, sin coincidencias y fallo con «Reintentar». Un refresco que falla con la lista ya cargada la deja y
     avisa con un toast (como la lista de clientes).
7. **La pestaña Biblioteca** pasa a enseñar esta pantalla y se retira su marcador de posición (`ProfessionalLibraryScreen` y su texto).
   Cuando lleguen plantillas (T4.15), ejercicios (T4.5) y cuestionarios (T7.6) se convertirá en las pestañas que dice el plan §5.1;
   hasta entonces el encabezado «Alimentos» del propio listado la nombra.

## Alternativas descartadas

- **Consulta directa a `foods` con `ilike` o `textSearch`.** Correcta y sencilla, pero bajo RLS no usa el índice (tabla de arriba): se
  quedaría bien en la beta y mal con el catálogo, y arreglarlo después cambiaría el repositorio y sus pruebas.
- **Función `SECURITY INVOKER` o `LEAKPROOF`.** La primera aplica la RLS y vuelve al recorrido completo; marcar `LEAKPROOF` los
  operadores exige superusuario y rompe la garantía que la RLS da (un operador que filtra valores por mensajes de error).
- **Columna `search_text` desnormalizada o vista materializada.** Otra cosa que mantener sincronizada con cada alta y edición, y con
  RLS encima sigue sin usar el índice: la RPC resuelve lo mismo sin estado nuevo.
- **`tsvector` (búsqueda de texto completo en español).** Su raíz de palabras acierta con «pollos» y falla con medias palabras («pol»)
  y con nombres compuestos del catálogo («Pollo, pechuga, sin piel»); el trigram con `unaccent` es lo que espera quien teclea.
- **Descargar el catálogo y filtrar en el móvil.** Miles de filas por sesión para una pantalla que el plan marca como solo en línea
  (§5.1: Biblioteca, sin modo sin conexión); y la caché persistida tiene un tope de ~2 MB (§8.1).
- **Paginación por claves o scroll infinito.** Ver el punto 4.

## Consecuencias y límites

- **Hasta T4.3 (alta de alimento propio) y T4.4 (importar el catálogo) la lista está vacía**: solo se ven los estados de vacío. Las
  pruebas cubren la lista llena con repositorios simulados; con datos reales solo se midió la función en la base local.
- La búsqueda es **solo por nombre**: una persona que teclee una marca («Danone») no encontrará «Yogur natural» de esa marca. Si
  hace falta, se añade `brand` a la expresión del índice en una migración nueva.
- **No se ha probado en un móvil** (fuente grande, TalkBack, teclado): queda para la comprobación manual del hito M4.
- Una persona que no es profesional no ve la pantalla (la guarda de zona es de experiencia; la seguridad es la RLS y la RPC, que
  devuelve vacío a cualquier otro rol).
