# 0030 · Alimentos propios: alta y edición con coma decimal, validación espejo de la base de datos y sin migración

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.3 (plan §13, M4: «Alta/edición de alimento propio (coma decimal)»; aceptación: «"72,5" se acepta;
  validación de rangos»). Continúa la pantalla Alimentos de T4.2 (ADR 0029).

## Contexto

La tabla `foods` (migración 004) ya admite alimentos propios: el profesional inserta con `owner_id = auth.uid()` y edita sus
columnas (`GRANT` por columna: `source` y `source_ref` no se pueden escribir, así que todo lo que él crea es `custom`), y las
restricciones `CHECK` fijan los rangos (kcal 0–1000, cada macro 0–100, fibra 0–100 o nula, suma de macros ≤ 101 g, nombre de 1–200
caracteres visibles, marca de 1–100 o nula). Los macros son `numeric(5, 2)` y las kcal `numeric(6, 2)`: la base redondea a dos
decimales al guardar. Faltaba la interfaz y, con ella, el primer sitio donde una persona escribe un número en un formulario.

## Decisión

1. **Sin migración.** Las políticas, los `GRANT` por columna y las restricciones de 004 ya cubren el alta y la edición propias, y las
   pruebas pgTAP `004` y `080` ya comprueban lo cruzado (un profesional no inserta con el dueño de otro ni edita lo ajeno). Esta
   tarea es solo de cliente. Se leen y se guardan con consultas directas bajo RLS (CRUD simple, plan §6): `foodsRepository.get`,
   `create(ownerId, input)` y `update(id, input)`. El dueño lo pone el cliente (la política exige que sea quien tiene sesión), y
   `update` de un alimento que no es suyo, no existe o es del catálogo no toca ninguna fila: `.single()` da `PGRST116` y llega
   como `not_found`.
2. **`parseDecimal(texto, decimalesMáximos?)` en `core/utils`** (la regla 9 de `CLAUDE.md` ya la nombraba). Acepta dígitos con
   **coma o punto** como único separador decimal (`72,5`, `72.5`, `,5`, `72,`) y rechaza todo lo demás: vacío, letras, dos
   separadores, signo, exponente, espacios por medio y separador de miles (`1.000` sería ambiguo: ¿mil o uno?). No se usa
   `Number()` ni `parseFloat`: el primero acepta `1e3` y `0x10` y ninguno entiende la coma. Con `decimalesMáximos` **redondea hacia
   arriba en el empate sobre el texto** (`72,555` con 2 → `72,56`), como el `numeric(_, 2)` de PostgreSQL al guardar: contrastado con
   la base en los casos de empate (`1,005`, `8,345`, `2,675`…) y sin pasar por `x * 100` (que da `100.49999999999999` para `1.005`).
   El teclado numérico de Android puede no traer la coma según el fabricante: por eso se acepta también el punto.
3. **Validación de dominio con Zod y códigos** (`domain/food-form.ts`, como el alta de T2.7): el esquema repite los límites de las
   restricciones de la base de datos y devuelve **códigos**, no textos (`nameRequired`, `required`, `numberInvalid`, `kcalRange`,
   `macroRange`, `fiberRange`, `macrosTooHigh`…), que la pantalla traduce con `library:form.validation.<código>`. Detalles:
   - El valor se **redondea a dos decimales antes de comprobar el rango** (`100,005` pasa a `100,01` y se rechaza, como haría la base).
   - La **suma de macros se hace en centésimas enteras** (`0,01 + 65,4 + 35,59` da `101.00000000000001` en coma flotante y se
     rechazaría un valor válido); el aviso va en el campo de las grasas, que es el último de los tres.
   - Los **cuatro valores básicos son obligatorios** (vacío no es 0: son datos de salud y un olvido no debe guardarse como cero),
     y la **fibra es opcional**: vacía se guarda `null` («sin dato») y `0` es un cero.
   - La longitud se cuenta en caracteres, no en unidades UTF-16 (como `char_length`).
   - **La base de datos sigue mandando**: si rechaza algo que el cliente dejó pasar (un nombre con caracteres invisibles, que
     `is_visible_text` no deja), llega como `AppError` `validation` con su texto genérico y un aviso con «Reintentar» solo si el
     código es pasajero.
4. **Pantallas** (`FoodFormScreen`: `NewFoodScreen` y `EditFoodScreen`; formulario con react-hook-form y `zodResolver`): fuera de
   las pestañas, como las invitaciones, con su propia cabecera (`/professional/food/new` y `/professional/food/[id]`). «Nuevo
   alimento» está encima de la lista; **tocar un alimento propio lo edita**, y los del catálogo son filas informativas (la edición
   comprueba también `isOwn` por si alguien abre la ruta a mano: «los alimentos del catálogo no se pueden editar»). Al guardar se
   vuelve a la lista. El teclado es el decimal y las etiquetas dicen la unidad; la fila pulsable lleva una etiqueta de accesibilidad
   propia («…, alimento propio») porque, como botón, el lector de pantalla no leería la etiqueta «Propio».
5. **Caché**: `useSaveFood` invalida todo lo de alimentos de la cuenta (`foodsKey`: búsquedas y fichas, ADR 0023) al terminar, también
   si falla. Es la invalidación que T4.2 dejó pendiente (guarda las búsquedas 5 minutos).

## Alternativas descartadas

- **`parseFloat`/`Number` con `replace(',', '.')`.** Acepta `12abc`, `1e3` y `1,2,3` según el caso: el formulario guardaría algo que
  la persona no escribió.
- **Rechazar más de dos decimales en vez de redondear.** Es más estricto que la base de datos y molesta a quien pega «72,555» de una
  etiqueta; redondear como ella lo hace es predecible.
- **Aceptar vacío como 0 en los macros.** Más cómodo, pero convierte un olvido en un dato falso en un plan de salud.
- **Una pantalla modal o una hoja inferior para el formulario.** Siete campos con teclado ocupan la pantalla; una ruta con cabecera
  y «atrás» es lo que ya usa el profesional (invitaciones) y funciona con TalkBack sin trampas de foco.

## Consecuencias y límites

- **Sin archivar ni borrar** alimentos: la política y la columna `archived_at` lo permiten, pero falta decidir la interfaz (qué ven
  los planes que lo usan: guardan una copia de nombre y macros, y `food_id` pasa a nulo si se borra). Se hará con el constructor de
  dietas (T4.9) o antes si hace falta.
- **Sin raciones** (`food_portions`), que el plan no pide para el MVP, y **sin comprobar duplicados** (la tabla no tiene unicidad
  por nombre).
- El nombre con caracteres invisibles solo lo rechaza la base de datos (mensaje genérico): validarlo en el cliente exigiría subir
  `hasInvisibleOrControl` de `onboarding` a `core`, un cambio aparte.
- **No se ha probado en un móvil** (teclado decimal, fuente grande, TalkBack): queda para la comprobación manual del hito M4.
