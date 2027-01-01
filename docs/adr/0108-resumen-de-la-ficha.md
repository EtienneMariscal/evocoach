# 0108 · La ficha del cliente: secciones en un control, resumen completo y botón de plan

- **Estado**: Aceptada
- **Fecha**: 2026-12-31
- **Tarea relacionada**: sigue al ADR 0106. Solo la app: sin migración, sin dependencias y sin módulos nativos. Cambia los ADR 0057, 0092 y 0106 en lo que se dice abajo.

## Contexto

El resumen de la ficha solo decía cómo va el cliente y sus planes: para saber cómo le va el peso o qué escribió en su check-in había que recorrer las pestañas. El diseño lo reúne en una pantalla, con las secciones en un
solo control y un botón fijo para su plan.

## Decisión

**1. Las secciones son un `SegmentedControl`** (`@/ui/primitives`): una lista de pestañas (`tablist`/`tab`) en la que la elegida lleva un borde visible, no solo otro tono. «Seguimiento» pasa a llamarse
«Progreso», como en la app del cliente: es lo que hace que las cuatro quepan a 360 dp. Con la letra grande, las que no caben pasan a otra línea.

**2. El resumen lleva, por orden**: cómo va, su semana, su constancia, el último peso con su línea, las medidas con lo que cambió cada una, el último check-in, los planes vigentes y «Desvincular». Cada tarjeta lee y
falla por su cuenta, con su «Reintentar». Lo que el cliente no ha registrado nunca no ocupa sitio.

**3. La constancia son las últimas doce semanas**, un cuadro por día: lleno si entrenó, un punto si solo marcó comidas. Se distinguen por la forma, no por el color, y el lector de pantalla oye los totales. Es lo
registrado, no la adherencia, y **no hay racha**: decisión del usuario.

**4. Del último check-in se ven sus tres primeras cifras** (escalas y números) y lo primero que escribió. Las preguntas las pone cada profesional, así que no hay unas fijas de ánimo o de sueño como en el diseño.

**5. Abrir la ficha anota más.** El resumen enseña peso, medidas y entrenos, y respuestas de un check-in, así que además de `view_client` anota `view_measurements` y, cuando las respuestas llegan, `view_checkin`. El
cliente verá hasta tres accesos donde antes veía uno. Es lo que ha pasado: callarlo sería ocultárselo.

**6. El botón de abajo depende de sus planes** (`clientPlanActions`): editar la dieta y la rutina vigentes; si no tiene ninguna, seguir con su borrador más reciente; si tampoco, crear un plan. No sale en «Planes», donde ya están
todos, ni mientras no se sepa cuáles tiene. `Screen` acepta `footer`: se queda fijo bajo el contenido, sin taparlo.

**7. Fuera, por decisión del usuario**: «Enviar mensaje» (la app no tiene mensajes) y el objetivo del cliente (no se guarda).

## Consecuencias y límites

- La ficha hace más lecturas al abrirse (dieta, rutina, comidas y entrenos de doce semanas, peso, medidas y check-in). Las comparte con «Progreso» y «Check-ins», que ya no vuelven a esperar por ellas.
- «Hoy» es el día del móvil del profesional. Con un cliente en otra zona horaria, el último cuadro puede ir un día por delante o por detrás.
- Un tipo de medida con muchos registros por detrás de otro que se mide más puede quedar fuera de los 400 más recientes: en «Progreso» sale siempre.
- Las marcas de comidas de doce semanas se leen en una consulta, y la API da 1000 filas como mucho: harían falta más de once comidas al día para que faltara alguna.
- **Falta verlo en un móvil real** con TalkBack, y contra la base de staging.
