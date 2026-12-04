# 0034 · Lista de planes y plan vacío: consultas bajo RLS sin migración, borrador siempre y plantillas en la Biblioteca

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.7 (plan §13, M4: «Lista de planes (plantillas/del cliente) + crear plan vacío»; aceptación: «Plan vacío
  creado como borrador»). Es la puerta de entrada del constructor de dietas (T4.8–T4.11) y de rutinas (T4.12–T4.13).

## Contexto

La migración 005 ya creó `plans` con su RLS y las restricciones del estado (`draft` ↔ sin `published_at`, una plantilla nunca es
`active`…). La ficha del cliente (ADR 0033) dejó el sitio de la pestaña «Planes», y el plan §5.1 pone las plantillas en la
Biblioteca. Falta lo que las llena: listar los planes y crear uno vacío.

## Decisión

1. **Sin migración.** Todo lo que hace falta está en la 005: el profesional LEE sus plantillas (`client_id is null`) y los planes de
   sus clientes con vínculo activo (`plans_select_visible`), y CREA con `plans_insert_own` (dueño = él; cliente nulo o con vínculo
   activo). Las columnas que se pueden insertar (`professional_id, client_id, kind, name, description, starts_on, ends_on` y los
   objetivos) NO incluyen `status`, `version` ni `published_at`: un plan nuevo es **siempre un borrador** y la app no puede
   elegir otra cosa. Publicar y archivar serán RPC (T4.17).
2. **`plansRepository`** (`src/features/plans/data`): `list(clientId | null)` (los planes de ese cliente, o las plantillas con
   `null`, del más reciente al más antiguo, con tope de 200) y `create(ownerId, clientId | null, input)`. La respuesta pasa por Zod
   (`kind` y `status` son los enums de la base): una forma inesperada es `unknown`, y los fallos, `AppError` sin el mensaje del
   servidor (ADR 0018). El `insert … select().single()` devuelve la fila creada gracias a que la política de lectura no consulta
   `plans` (lo explica la migración 005).
3. **Una lista, dos usos.** `PlansPanel({ clientId })` sirve a la pestaña «Planes» de la ficha (con el id de la cuenta del cliente) y
   a la sección «Plantillas» de la Biblioteca (`clientId = null`). Va ordenado por el dominio (`sortPlans`): el activo, los
   borradores, los archivados; dentro de cada grupo, el más reciente. Cada fila dice el tipo, el estado **con texto** y la fecha de
   actualización. No se virtualiza (`FlashList`): el repositorio trae como mucho 200 y la lista vive dentro de una pantalla que ya
   se desplaza; con el constructor y las plantillas por carpetas (T4.15) se reevaluará.
4. **Claves de caché** `['plans', cuenta, 'list', clientId | 'templates']` (ADR 0023). Crear invalida TODA la familia de planes de la
   cuenta (`plansKey`), también si falla: el servidor pudo guardarlo antes de perderse la respuesta, y refrescar todas las
   listas cuesta una consulta y evita decidir cuáles afecta (T4.16 asignará plantillas a clientes). `onSettled` no devuelve la promesa de la invalidación para que la pantalla
   vuelva atrás sin esperar el refresco.
5. **Alta: una ruta** `professional/plan/new`, fuera de las pestañas, con `clientId` opcional en la ruta (sin él es una plantilla).
   El formulario pide el **tipo** (dieta o rutina, un grupo de opciones `radiogroup`, la elegida lo dice con `checked`) y el
   **nombre** (1–120 caracteres, medidos como la base: caracteres, no unidades UTF-16, y sin los espacios de los extremos). El
   esquema Zod da CÓDIGOS (`kindRequired`, `nameRequired`, `nameTooLong`) y la pantalla los traduce con `plans:form.validation.*`; una
   prueba exige que los textos y los códigos coincidan. Al guardar vuelve atrás (a la ficha o a la Biblioteca, cuyas listas se han
   invalidado); si falla, un aviso con «Reintentar» conserva lo escrito.
6. **«Plantillas» es la tercera sección de la Biblioteca** (`LibrarySection = 'foods' | 'exercises' | 'templates'`), no una pestaña
   nueva: el plan §5.1 la pone ahí y evita una cuarta pestaña en la zona del profesional. La Biblioteca importa `TemplatesScreen`
   del `index.ts` de `plans` (las features solo se hablan por su índice). El selector pasa a `Box row wrap`: con tres botones y
   fuente grande no caben en una línea.
7. **Dos piezas compartidas, extraídas de paso** (la deuda que anunció el ADR 0033): `StackHeader` (`src/ui/primitives`) sustituye
   las copias de la cabecera de las pantallas fuera de las pestañas (biblioteca, ficha, invitaciones), y `execute` pasa de `library/data` a `core/supabase`
   porque ya lo usan dos features. Sin cambios de comportamiento.

## Alternativas descartadas

- **Una RPC `create_plan`.** El borrador ya lo garantizan las columnas permitidas y la RLS; una RPC no añadiría seguridad y sí una
  migración y una pgTAP más.
- **Elegir tipo y nombre en dos pasos.** Un formulario de dos campos no lo justifica.
- **Crear el plan y entrar directamente en el constructor.** El constructor no existe aún (T4.8); hoy se vuelve a la lista. Cuando
  exista, `onSuccess` navegará a `plan/[id]`.
- **Una pestaña «Plantillas» propia en la zona del profesional.** Ver el punto 6.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack): queda para la comprobación manual del hito M4.
- Las filas **no son pulsables** hasta el constructor (T4.8): un plan vacío se ve en la lista pero no se puede abrir ni borrar.
  Tampoco hay archivar ni borrar desde la lista (T4.15, T4.17).
- Dos planes pueden llamarse igual: la base no lo impide y a un profesional con varias dietas «Definición» le conviene poder
  distinguirlas por la fecha, que la fila ya enseña.
- La base rechaza un nombre hecho solo de caracteres invisibles (`private.is_visible_text`); la app solo recorta espacios, así que
  ese caso sale como el error genérico del servidor. La limpieza de nombres de cliente a servidor llega con T10.5.
