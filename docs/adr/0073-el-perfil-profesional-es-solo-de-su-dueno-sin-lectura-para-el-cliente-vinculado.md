# 0073 · El perfil profesional es solo de su dueño: sin lectura para el cliente vinculado

- **Estado**: Aceptada.
- **Fecha**: 2026-12-21
- **Tarea relacionada**: T8.4b (arreglo aparte que dejó la T8.4, ADR 0072, «Límites conocidos»). Una migración (030), sin dependencias npm nuevas y sin módulos
  nativos. Cambia una política de RLS existente (CLAUDE.md: solo con pruebas nuevas, aquí en `041_professional_profiles_own_only` y en las que decían lo contrario).

## Contexto

La migración 003 (T1.4) creó la política `professional_profiles_select_linked`: «el cliente ve el perfil profesional de su profesional». Una política de filas no
distingue columnas, así que un cliente con vínculo activo leía la fila ENTERA de `public.professional_profiles` de su profesional:

| Columna | Qué es | Por qué no debe verla el cliente |
|---|---|---|
| `inactivity_threshold_days` | Los días de silencio tras los que el Panel marca «inactivo» (T8.4, editable) | Criterio interno de alerta: saberlo permite ajustar el comportamiento a él |
| `registration_number` | Número de colegiado, autodeclarado | Dato profesional que el cliente nunca ha necesitado leer por la API |
| `bio`, `business_name`, `specialties` | Presentación del profesional | Hoy los da `my_professional()` (`business_name`, `specialties`); `bio` no la lee nadie del cliente |

La app del cliente no lee la tabla (el nombre le llega por la RPC `my_professional()`, ADR 0027), pero con la API sí: con la sesión de un cliente vinculado,
`from('professional_profiles').select('inactivity_threshold_days').eq('user_id', <profesional>)` devolvía el valor (comprobado contra el PostgREST local en la
T8.4 y otra vez antes de esta migración). No es un dato de salud, pero es un dato del profesional que la app promete no enseñar y que una política de la 003
abrió sin que ninguna pantalla lo necesitara.

## Qué lee hoy la tabla (y qué depende de la política)

Antes de decidir se buscó con Grep todo uso de `professional_profiles` en `src/`, `shared/`, `supabase/functions/`, `scripts/`, `e2e/` y las migraciones:

- **Aplicación**: solo `dashboardRepository.readThreshold` / `saveThreshold` (T8.4), con la sesión del PROFESIONAL y su propia fila (`professional_profiles_select_own` y
  `professional_profiles_update_own`). Ninguna pantalla ni repositorio del cliente la consulta, ni la embebe en otra consulta.
- **RPC**: `my_professional()` (014), `preview_invitation` y `complete_onboarding` (007) y `get_dashboard` (029) son SECURITY DEFINER (`private`), dueñas de la
  tabla: no pasan por la política. Las claves foráneas hacia la tabla (`invitations`, `foods`, `exercises`, `plans`, `checkin_templates`) no pasan por RLS.
- **Políticas de otras tablas**: ninguna consulta `professional_profiles` en su cuerpo.

Es decir: la política no la usa nadie con efecto, solo la API a mano.

## Opciones

- **(a) Quitar `professional_profiles_select_linked`.** La tabla queda abierta solo a su dueño. Nada de la app cambia. Una línea de migración.
- **(b) Sacar el umbral a una tabla propia del profesional, sin lectura para clientes.** Arregla solo una columna (`registration_number`, `bio` y `business_name`
  seguirían legibles) y cuesta una tabla nueva con RLS, `GRANT`, pruebas, el traslado de `get_dashboard` y de `readThreshold`/`saveThreshold`, y una migración de
  datos. Es mucho más para cubrir menos.
- **(c) Una vista `security_invoker` o una RPC con solo las columnas públicas.** Es lo que haría falta SI el cliente necesitara leer algo del perfil, y ya existe:
  `my_professional()` (nombre, negocio y especialidades). Añadir una vista duplicaría esa RPC y mantendría una superficie nueva sin un uso.

## Decisión

**(a): se quita la política** (migración 030, `drop policy professional_profiles_select_linked`). Es la más simple que cumple, cierra TODAS las columnas a la vez
(`inactivity_threshold_days`, `registration_number`, `bio`, `business_name` y `specialties`) y no deja nada nuevo que mantener.

1. **El profesional conserva lo suyo.** `professional_profiles_select_own` y `professional_profiles_update_own` no cambian, ni los `GRANT` de columna: sigue
   leyendo y editando su fila, y `get_dashboard` (DEFINER) sigue aplicando su umbral cuando se llama sin argumento.
2. **El cliente sigue viendo a su profesional por `my_professional()`**, que devuelve solo `full_name`, `business_name` y `specialties` (una prueba fija esas tres
   claves y ninguna más). `bio` y `registration_number` no se enseñan al cliente en ninguna pantalla.
3. **Regla para lo que venga**: si una pantalla del cliente necesita otro dato del profesional (la biografía, por ejemplo), se añade a una RPC con columnas
   explícitas, como `my_professional`; nunca se reabre una política `select` sobre esta tabla.
4. **`private.my_professional_ids()` se queda.** Solo la usaba esta política; es un ayudante de lectura propia, sin efectos y con pruebas (003), y no abre nada
   por sí sola. Quitarlo sería una segunda responsabilidad en la misma migración.

## Pruebas

- **Nueva, `041_professional_profiles_own_only` (29 pruebas)**. Negativas: un cliente vinculado, el de otro profesional, uno sin alta y `anon` no leen la tabla ni
  pidiendo el umbral, el colegiado, la biografía o el negocio por separado, ni uniendo desde su vínculo (lo que hace un embebido de PostgREST); intentar
  cambiar el umbral o el colegiado de su profesional no toca la fila (se comprueba después como `postgres`); un profesional no ve ni cambia la fila de otro.
  Positivas: el profesional lee y cambia su umbral y su colegiado, `get_dashboard` le sigue devolviendo a su cliente, y `my_professional()` da a su cliente
  exactamente `business_name`, `full_name` y `specialties`. Fija además que la única política de lectura es la del dueño.
- **Cambiadas con motivo**: `003_links` (el conjunto de políticas ya no incluye `select_linked`; `cli-a` ya no ve el perfil profesional de `pro-a`), `007_onboarding_rpcs`
  (tres comprobaciones que decían que el cliente recién vinculado lo leía: ahora no) y la matriz `080_rls_matrix_core` (`professional_profiles · select`: `cli_a` y `cli_b`
  pasan de `ok:1` a `ok:0`). El resto de la matriz no se mueve.
- Comprobado además contra el PostgREST local con las sesiones de `pro-e` y `cli-e` de la semilla: antes de la migración el cliente leía el umbral y el colegiado;
  después recibe una lista vacía, y el profesional sigue leyendo y guardando el suyo.

## Consecuencias

- Un cliente con la API (o un cliente HTTP a mano) ya no obtiene ninguna columna de `professional_profiles` de su profesional. La app no cambia.
- La migración es hacia delante y reversible por otra posterior (recrear la política), pero no hay motivo para volver a abrirla.
- **No se aplica a staging con esta tarea**: se deja el `--dry-run` hecho y se pide permiso expreso para el `--yes` (CLAUDE.md).
- `database.types.ts` no cambia (una política no sale en los tipos generados): `npm run db:types` se ejecutó y el resultado es idéntico.
- Queda anotado en la 0072 («Límites conocidos») que este límite ya está resuelto por esta decisión.
