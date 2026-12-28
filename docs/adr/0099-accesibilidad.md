# 0099 · Accesibilidad: letra al máximo, nombres y tamaños

- **Estado**: Aceptada
- **Fecha**: 2026-12-28
- **Tarea relacionada**: T10.1 («Auditoría de accesibilidad (TalkBack, 200 %, contraste) + arreglos», aceptación: «Lista sin bloqueantes»). Solo la app: sin migración, sin dependencias y sin módulos nativos.

## Contexto

Las primitivas ya traían nombre, rol, estado y 48 dp, y una prueba vigila el contraste (ADR 0006 y 0020). Pero **nadie había mirado las pantallas** con la letra y el tamaño de pantalla al máximo que permite
Android, que es lo que pide el plan (§8.2), ni comprobado qué le llega de verdad al lector de pantalla.

## Decisión

**1. Un recorrido automático por todas las pantallas (`e2e/a11y/`).** En un emulador, con la base de los E2E y datos a propósito largos, abre cada ruta de `src/app`, la recorre entera y lee el árbol que Android da a
TalkBack. Cada pantalla se mira de dos formas: como viene de fábrica y con la letra al 200 % en una pantalla de 320 dp de ancho, que es el caso peor. Falla si encuentra:

| Aviso | Qué es |
| --- | --- |
| `no-name` | Un control que el lector de pantalla no sabe nombrar |
| `small-target` | Un control de menos de 48 dp |
| `unread-text` | Texto que se ve dentro de un control y no está en su nombre: no se oye |
| `repeated-name` | Dos controles a la vista que se llaman igual |
| `cut-off` | Un texto que se sale de la pantalla |
| `squeezed` | Un texto con más renglones que palabras: no le queda sitio y se parte por cualquier letra |

Una prueba exige que toda ruta esté en `e2e/a11y/routes.ts`. Corre cada noche con los flujos E2E (ADR 0098) y deja las capturas en su artefacto.

**2. La letra crece hasta el doble, y la que ya es grande, menos** (`theme.maxFontScale`). Al 200 %, un título de 28 pasaba a 56 y las palabras no cabían. Desde Android 14 el propio sistema lo hace así; con estos topes ocurre
igual en los anteriores. Lo que se lee (párrafos, etiquetas, botones) llega siempre al doble, que es lo que pide WCAG 1.4.4. El interlineado lleva el mismo tope: React Native en Android no
se lo pone y los renglones de un título quedaban muy separados. Desde 1,5×, una palabra que aun así no cabe se parte con guion y por sílabas.

**3. Las filas saltan de línea en vez de estrecharse** (`Column`). Cada hueco de una fila dice cuánto necesita para leerse, y esa medida crece con la letra. Con la letra normal nada cambia; con la grande, el control de la
derecha baja a la línea siguiente. `ListItem` ya lo hace solo. **`Column` no lleva `flexShrink` a propósito**: si es el único hueco de la fila que crece y encoge, Yoga ignora el ancho pedido
(`singleFlexChild` en `CalculateLayout.cpp`) y la fila no salta nunca. Con Jest no se ve: lo enseñó el emulador.

**4. En las barras que no se desplazan la letra crece hasta 1,3×** (`theme.maxFixedScale.bar`): cabecera, pestañas, insignia de sincronización y selector de «Progreso», que se comía media
pantalla (`<Button oneLine>`). Un título largo de cabecera crece solo hasta donde cabe entero. No se pierde nada: el nombre de cada pestaña está también, más grande, en su cabecera, y el lector de pantalla lee el texto entero.

**5. Las casillas y las opciones crecen con la letra, y su marca con ellas** (hasta 1,5×).

**6. Lo que se toca sale de `@/ui/primitives`.** ESLint prohíbe ahora importar `Pressable`, `Text`, `TextInput` y similares de `react-native` en una pantalla. Ninguna lo hacía.

## Lo que encontró

**Ningún control sin nombre ni de menos de 48 dp en toda la app.** Los fallos estaban en la letra grande y en lo que se oye:

| # | Qué pasaba | Dónde |
| --- | --- | --- |
| 1 | El nombre del cliente quedaba en una columna de una letra, porque «Desvincular» ocupaba la fila | Clientes; lo mismo en el Panel y en el constructor de planes |
| 2 | **Una casilla marcada no se distinguía de una sin marcar salvo por el color**: la marca no cabía y desaparecía | Todas las casillas |
| 3 | Nombres de pestaña cortados («Pro…», «Ch…») y medio tapados por la barra de Android | Las dos zonas |
| 4 | Títulos de cabecera cortados («Borrar mi…») y palabras partidas en los encabezados | Toda la app |
| 5 | La insignia de sincronización se reducía a «✓» | Zona del cliente |
| 6 | Los campos de una serie se partían («Repeti/cione/s») | Entreno y constructor de rutina |
| 7 | **El último botón del entreno quedaba bajo la barra de Android, también con la letra normal** | Entreno en curso |
| 8 | Con el lector de pantalla, los campos de todas las series se llamaban igual | Entreno en curso |
| 9 | Dos «Reintentar» iguales si fallaban las dos fotos | Comparador |
| 10 | El fallo de una miniatura se veía, pero no se oía | Galería |
| 11 | Un aviso largo del panel se salía de la pantalla | Ficha del cliente y Panel |

## Consecuencias y límites

- La pasada nocturna y la de los PR que tocan `e2e/` duran ahora entre 25 y 35 minutos (la parte más larga, el profesional con la letra grande, son 22).
- **TalkBack no se ha probado con el oído.** El recorrido comprueba qué recibe, no cómo suena ni en qué orden se navega. Queda una prueba corta en un móvil: «Prueba con TalkBack» en `e2e/README.md`.
- Es un emulador con Android 13. No se ha probado en un móvil ni en iOS.
- **Un nombre largo puesto por la persona** (el de un plan o un cliente) puede acabar en «…» en la cabecera; el completo está en la pantalla de la que se viene. En 320 dp les pasa también a los dos títulos
  más largos de la app, «Quién ha visto mis datos» y «Pendiente de sincronizar», incluso con la letra normal.
- Las pantallas con fotos no se dejan capturar (ADR 0087): se revisa su árbol, sin imagen.
- El recorrido no entra en los diálogos del sistema ni en los estados que no salen con sus datos (los errores, por ejemplo): esos usan las mismas primitivas.
- **No lo detecta todo.** Que una palabra se parta en una fila que aún tiene algo de sitio, o que algo quede feo, solo se ve en las capturas: conviene mirarlas cuando se toque una primitiva.

## Alternativas consideradas

| Alternativa | Por qué no |
| --- | --- |
| Accessibility Scanner de Google, a mano | Hay que instalarlo y repetirlo pantalla a pantalla; no avisa cuando algo se vuelve a romper |
| Dejar que la letra crezca al doble en todas partes | Las palabras de los títulos no caben en 320 dp, y las barras tienen el alto fijo |
| Cambiar de fila a columna a partir de cierto tamaño de letra | Un salto brusco que depende del texto y del móvil: `Column` decide según si cabe |
| Comprobarlo con Jest | Jest no mide: no sabe si un texto cabe |
