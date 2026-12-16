# 0063 · Cuestionarios de check-in I: el constructor del profesional, con preguntas solo-añadir y dos RPC atómicas

- **Estado**: Aceptada
- **Fecha**: 2026-12-16
- **Tarea relacionada**: T7.6 (plan §13, M7: «Constructor de cuestionario (tipos, orden, obligatoriedad, _append-only_)»; aceptación:
  «Editar una pregunta archiva la anterior»). Con migración 024 (dos RPC), sin dependencias nuevas y sin módulos nativos (no hace falta
  otra build).

## Contexto

La migración 009 (T1.8) dejó las tablas `checkin_templates` y `checkin_questions`, y la regla central: **una pregunta no cambia nunca**
(el _trigger_ `protect_checkin_question` solo deja mover `position` y archivarla, una vez y sin vuelta atrás), porque las respuestas ya
dadas son de ESA pregunta. Las respuestas, además, copian el texto y el tipo (`checkin_answers.question_label`/`question_type`, sin
clave foránea): el historial de un cliente no depende de que la pregunta siga viva. Esta tarea es la primera pantalla sobre eso. Asignar
el cuestionario a un cliente es T7.7; crear los check-ins, T7.8; el formulario del cliente, T7.9; la revisión, T7.10.

## Decisiones

1. **Editar una pregunta es UNA RPC, no dos peticiones.** Editar = archivar la vigente y crear otra, y las dos cosas tienen que pasar
   juntas: si la conexión se corta entre una y otra, el cuestionario se queda sin la pregunta (archivada y sin sustituta) o con las dos.
   `replace_checkin_question(pregunta, tipo, texto, ayuda, obligatoria, config)` lo hace en una transacción: bloquea la plantilla,
   relee la pregunta ya con el bloqueo, la archiva (`archived_at = now()`), inserta la nueva **en la misma posición** (el orden del
   cuestionario no se mueve) y devuelve su id. Si otra sesión la editó o la quitó mientras tanto (o la plantilla está archivada) responde
   `conflict` y no toca nada. Es lo que la pantalla enseña como «Esto ya ha cambiado» y la relectura trae lo que hay ahora.
2. **Reordenar es otra RPC con la lista COMPLETA** (como en ADR 0038 y 0040): `reorder_checkin_questions(plantilla, ids)` exige que la
   lista sea EXACTAMENTE las preguntas vigentes (misma cuenta, todas suyas, sin repetir; si no, `conflict`) y las numera de 0 a n-1
   en una sola sentencia. Las archivadas no se tocan: no se ven y su posición no importa. La app manda siempre la lista completa
   resultante de `moveQuestionId` (dominio: intercambia con el vecino; `null` en los extremos).
3. **Añadir y quitar son escrituras simples bajo RLS.** Añadir pone la pregunta AL FINAL: la mayor `position` de la plantilla
   (archivadas incluidas) más 1, leída justo antes. `position` no es única en la base, así que dos dispositivos a la vez pueden repetirla:
   `sortQuestions` desempata por id y el siguiente reordenar la normaliza. Quitar es archivar (`update … archived_at`, que la política y la
   _grant_ de la 009 ya permiten) y devuelve `not_found` si ya estaba archivada o no es suya. La fecha es la del dispositivo: solo importa
   que no sea nula. **Nada se borra**, ni preguntas ni plantillas: archivar una plantilla también apaga `is_default` (la restricción
   `default_not_archived` lo exige) y lo ya respondido con ella se conserva.
4. **La lista y el constructor solo piden lo vigente.** `list()` lee las plantillas con `archived_at is null` y cuántas preguntas
   vigentes tiene cada una en la misma consulta (`checkin_questions(count)` con el filtro de vigentes en el recurso embebido); `read(id)`
   trae la plantilla con sus preguntas vigentes o `null` si ya no está o no es suya (la RLS no distingue las dos cosas y la pantalla tampoco).
   Las archivadas las leerán por su check-in T7.9 y T7.10: son historial del cliente (la RLS ya se lo deja ver).
5. **El formulario de una pregunta valida con los mismos límites que la base** (`is_valid_question_config`, 009), con códigos de error
   (`checkins:question.validation.<código>`, catorce) en vez de textos. Todo son cadenas en el formulario y `toQuestionInput` da lo que se
   guarda o `null`. Detalles que no son obvios:
   - Cada tipo guarda **solo su configuración**: la escala es siempre 1–10 y el sí/no no lleva nada (`{}`); un número admite mínimo, máximo,
     paso y unidad; una opción (o varias) lleva la lista; un texto, un máximo de caracteres. Lo escrito en los campos de otro tipo se
     descarta al guardar.
   - El máximo menor que el mínimo se marca en el campo del máximo (`rangeOrder`). Mínimo y máximo se leen con `parseDecimal` (coma o punto,
     dos decimales), el paso con cuatro (mínimo 0,0001, como la base) y todos por debajo de 100 000 000 en valor absoluto.
   - Las opciones se escriben **una por línea**: sin espacios de más ni líneas vacías, de 2 a 20, de hasta 80 caracteres y sin repetir
     EXACTAS (la base compara cadenas: «Casa» y «casa» son dos opciones; no se intenta ser más listo que ella).
   - Longitudes en CARACTERES (`lengthOf`), no en unidades UTF-16: así cuenta `char_length`, y un emoji no se pasa del tope por contar doble.
   - `questionToFormValues` es la inversa (con coma decimal y sin separador de miles, que `parseDecimal` leería mal): se prueba la ida y
     la vuelta de cada tipo.
6. **El formulario de edición conserva la pregunta que abrió.** Al guardar, el cuestionario se relee y la pregunta antigua ya no está
   (la sustituyó otra). Sin cuidado, el formulario pasaría a «Esta pregunta ya no está» por debajo de la persona mientras aún espera el
   resultado, o mientras ve el aviso de un fallo con lo escrito. `QuestionFormScreen` guarda la pregunta la primera vez que la ve (se
   ajusta el estado al renderizar, no en un efecto) y, si al abrir ya no existe (otro dispositivo la editó o la quitó), lo dice.
7. **La pantalla.** «Cuestionarios» es la cuarta sección de la Biblioteca (`LibrarySections`, tras Plantillas) y las rutas son
   `professional/checkin-template/new` (el alta, solo el nombre; al crear abre el constructor con `router.replace`, para que volver
   atrás no lleve a un alta vacía), `professional/checkin-template/[id]` (el constructor) y `professional/checkin-template/[id]/question`
   (`questionId` opcional: sin él se añade, con él se edita). El orden se cambia con «Subir»/«Bajar» tras un botón «Opciones» (el patrón
   de ADR 0040: un lector de pantalla no puede arrastrar), que se desactivan en los extremos y se leen (`disabled`, no solo se ven). Todos
   los botones del cuestionario se bloquean mientras hay una escritura en curso, y esa escritura no termina hasta releer (ADR 0041): así no
   se puede volver a actuar sobre una pregunta con lo que se leyó antes de guardar. Quitar una pregunta y archivar el cuestionario piden
   confirmación con `Alert` y dicen que las respuestas ya dadas se conservan. `library` importa `checkins` por su índice (como `plans`);
   `checkins` no importa de `library`, `plans` ni `clients`. `moveQuestionId` es un duplicado pequeño y deliberado de `moveId` de `plans`
   (dos features que no se importan entre sí valen más que un helper compartido de seis líneas).
8. **`routeParam` pasa a `core/utils`.** Lo usaban solo las pantallas de fotos (T7.5) y ahora también las de cuestionarios; se mueve junto
   con su prueba, sin cambiar su comportamiento.

## Seguridad de la migración 024

Autorrevisión (no se ha pedido el agente `security-auditor`; el CI repite las guardas estructurales):

- Las dos RPC siguen el patrón de las 017 y 018: `public.*` es `SECURITY INVOKER` de una sola sentencia con `revoke all … from public, anon` y
  `grant execute … to authenticated`; la lógica es `private.*` `SECURITY DEFINER` con `search_path = ''` y nombres siempre calificados.
- **Quién llama se comprueba dentro**, no se confía en la RLS (la función la salta): `private.lock_editable_checkin_template` exige sesión,
  rol `professional` y que la plantilla sea suya; si no, `forbidden`. Una pregunta que no existe y una que es de otro profesional dan el MISMO
  error (`forbidden`), así que no se distingue un id inventado de uno ajeno. `lock_editable_…` no es invocable por nadie (`revoke all` a todos);
  solo la llaman las funciones `private` del mismo dueño.
- **Qué se escribe lo decide la función**, no el cliente: `reorder` solo actualiza `position` de filas cuya pertenencia a la plantilla y
  vigencia ha comprobado ella misma antes; `replace` toma la plantilla de la pregunta (inmutable por el _trigger_) y no de un parámetro, y el
  `insert` de la nueva sigue pasando por los `CHECK` de la tabla (etiqueta visible, configuración válida para el tipo).
- **Concurrencia**: el `for update` de la plantilla serializa `reorder`, `replace` y los `insert` de preguntas (su clave foránea toma
  `for key share`). No bloquea el archivado simple de una pregunta, y no hace falta: lo peor es que `reorder` ponga posición a una ya
  archivada, que no se ve.
- **pgTAP** (`032_checkin_question_rpcs.test.sql`, 60 pruebas): existencia, `SECURITY DEFINER` y `search_path` vacío de los `private.*`, matriz
  de `EXECUTE` (anon, sin sesión, cliente, sin rol y otro profesional, denegados), reordenar y sustituir en el caso feliz (posiciones, que lo
  archivado no cambia de contenido y que la nueva ocupa la posición de la vieja), cada caso de `conflict` (faltante, ajena, repetida, archivada
  en lugar de vigente, nula, vacía, plantilla archivada), doble sustitución, **atomicidad** (una configuración inválida, una etiqueta vacía o
  una sola opción dejan la pregunta vieja viva y sin nueva), cambio de tipo, y que el cliente de un check-in sigue leyendo las seis preguntas
  (también la archivada) de la plantilla de su check-in mientras otro profesional no ve ninguna.

## Verificado

- `npm run check` en verde: 261 suites y 5309 pruebas, `i18n:check` con 1029 claves definidas y 878 usadas (sin faltantes ni huérfanas), capas sin violaciones (549 módulos).
- `npx supabase db reset` aplica la migración 024 y `npx supabase test db`: 36 ficheros y 3394 pruebas, todas en verde (incluye las 60 nuevas y
  las guardas estructurales).
- **Dominio** (57 pruebas): orden, `moveQuestionId` (extremos, id desconocido, no muta), los catorce errores del formulario con sus bordes
  (199/200/201 caracteres, 1/2/20/21 opciones, 0/1/2000/2001), coma y punto, ida y vuelta de cada tipo y que los campos de otro tipo no se
  guardan.
- **Repositorio** (33 pruebas): cada consulta con sus filtros y columnas (solo vigentes, recuento de vigentes, `maybeSingle`), la posición al
  final con y sin preguntas, el cuerpo de cada RPC, la configuración que viaja (cada clave) y que un fallo sale como su código y nunca con
  el mensaje del servidor.
- **Hooks** (34 pruebas): claves `[checkins, cuenta, …]`, que cada escritura llama con lo que toca, invalida y sigue «en curso» hasta releer,
  también si falla, y que sin sesión falla con `auth` sin escribir.
- **Pantallas** (71 pruebas, con el repositorio sustituido): la sección de la Biblioteca, lista (orden, singular/plural, vacío, carga, fallo con
  «Reintentar», aviso si la relectura falla), alta (vacío, solo espacios, límite, recorte, fallo y reintento, la pila), constructor (orden por
  posición, extremos desactivados, la lista COMPLETA que se manda, conflicto, quitar y archivar con confirmación, botones bloqueados mientras
  se escribe, renombrar) y formulario de cada tipo (campos propios, teclado decimal, errores por campo, editar sustituye, la pregunta que
  ya no está, el formulario que no cambia al releer).
- **PostgREST local** (un guion de usar y tirar, con el cliente `supabase-js` real y las MISMAS cadenas de consulta que el repositorio, con dos
  profesionales de la semilla): 30 comprobaciones en verde. Cubre `list` con el recuento de vigentes (`checkin_questions(count)` con el
  filtro del recurso embebido), `read` con las preguntas y su configuración, el alta al final, sustituir (la vieja archivada y sin cambios, la
  nueva en su posición, `conflict` sobre una ya archivada), reordenar con la lista completa y con una que ya no lo es (`conflict`), quitar
  (una fila y, otra vez, ninguna), renombrar, archivar, el aislamiento entre profesionales (`null`, `forbidden` y ninguna fila tocada), una
  configuración inválida (la base la rechaza y la pregunta vigente queda intacta) y una plantilla archivada (`conflict`).
- **Migración 024 en staging**: aplicada el 2026-12-16 con `supabase db push --remote` (antes, `--dry-run`: solo ella, sin la semilla), con
  el permiso duradero para migraciones ya verificadas. `list_migrations` la muestra y los avisos de seguridad del proyecto no nombran ninguna
  de las funciones nuevas (los que salen son anteriores a esta tarea).
- **Mutación**: 205 mutantes (uno por cambio, sobre dominio, repositorio, hooks y pantallas) y los 205 muertos; la huella del código era
  idéntica antes y después. La primera pasada dejó vivos 14, y cada uno enseñó algo que ya está en una prueba:
  - Mis datos de prueba dejaban `position` en 0 y `help` en `null`: el mapeo de la fila podía poner un 0 y un `null` fijos sin que nada
    lo notara. Ahora una pregunta con posición 3 y ayuda se lee tal cual.
  - El tope de la lista (200) se comparaba con la propia constante: subirla no rompía nada. Ahora se compara con el número.
  - La prueba del orden con el mismo nombre usaba «Semanal»/«semanal» con la más reciente en segundo lugar, y el orden «sensible a
    mayúsculas» da el mismo resultado por casualidad. Ahora el caso es el contrario, con mayúsculas y con tilde.
  - `maxLength` de los campos, el botón «ocupado» al guardar, el bloqueo del resto de botones mientras se QUITA una pregunta o se ARCHIVA
    el cuestionario (solo estaba probado con el reordenado) y el «Reintentar» del aviso de relectura no tenían prueba propia.
  - La prueba del formulario que conserva la pregunta comprobaba su resultado ANTES de que la relectura llegara a la pantalla, así que
    pasaba aunque el formulario cambiara. Ahora espera ese turno (`advanceTimersByTimeAsync(0)`).
  - El título de la cabecera no se pinta como texto en Jest (el _stack_ nativo lo deja en la propiedad `title`): se comprueba ahí.

## No verificado

- **Nada en un móvil.** Las pantallas se han probado con el repositorio sustituido (RNTL); el repositorio, con `supabase-js` sustituido, y la
  base, con SQL en pgTAP. Lo que une las tres cosas se probó contra el Supabase LOCAL (ver «Verificado»), no en un móvil ni contra staging.
- **Accesibilidad en móvil** (TalkBack, fuente grande): los nombres, roles y estados están en las pruebas; falta pasarlo por el lector real.
- **Detalles visuales y de concurrencia que se dejan** (autorrevisión, tres notas menores): al archivar un cuestionario la pantalla puede
  enseñar un instante «Este cuestionario ya no está» mientras se cierra (la relectura que espera la escritura ya no lo trae); el
  «Reintentar» de un movimiento fallido reenvía el orden del render en que se pulsó, así que con edición concurrente acaba en `conflict`; y
  el `maxLength` de los campos cuenta unidades UTF-16 y la validación caracteres, con lo que un emoji corta antes (nunca después) del límite.
- **Sin tope de plantillas ni de preguntas por plantilla** (T10.5, anotado en la 009): hasta entonces una plantilla puede crecer sin límite
  y la lista trae como mucho 200 plantillas.
- **No hay números negativos en el rango** de una pregunta numérica: `parseDecimal` no admite signo. Los valores de un check-in habitual
  (peso, perímetros, horas, litros) no son negativos.

## Alternativas descartadas

| Alternativa                                                          | Por qué no                                                                                                                                                                                   |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editar con dos peticiones (archivar + insertar) desde la app          | Si se corta entre las dos, el cuestionario queda sin la pregunta o con las dos; PostgREST no ofrece transacción entre peticiones.                                                          |
| Permitir editar el contenido de una pregunta en el sitio              | Cambiaría el sentido de respuestas ya dadas (y la 009 lo prohíbe con un _trigger_): por eso editar es sustituir.                                                                           |
| Reordenar con una petición por pregunta                                | Un fallo a medias deja el orden mezclado; la lista completa en una sentencia no tiene estado intermedio.                                                                                     |
| Reordenar arrastrando                                                  | No es accesible con lector de pantalla; «Subir»/«Bajar» sí (ADR 0040).                                                                                                                      |
| Borrar de verdad las preguntas y las plantillas                        | Las respuestas ya dadas dependen de ellas; archivar es lo que la 009 prevé.                                                                                                                  |
| Comparar las opciones sin distinguir mayúsculas al validar              | La base compara cadenas exactas; una regla distinta en la app rechazaría lo que la base acepta (y al revés si se cambiara la base).                                                         |
| Un selector compartido de «mover» con `plans`                            | Dos features que no se importan entre sí; el duplicado es de seis líneas y está probado en ambos sitios.                                                                                  |
