# 0104 · Base visual: iconos, tarjetas con sombra, botones en píldora y barra flotante

- **Estado**: Aceptada
- **Fecha**: 2026-12-31
- **Tarea relacionada**: el hueco que dejó el ADR 0020 (iconos y componentes propios del diseño). Solo la app: sin migración, sin dependencias y sin módulos nativos.

## Contexto

El ADR 0020 llevó a la app los colores, la tipografía y el espaciado del sistema de diseño, pero no los iconos ni las piezas. Además, el diseño ha cambiado: «Hoy», «Ficha del cliente» y los widgets
usan tarjetas de radio 24 con sombra suave, botones en píldora y una barra de pestañas flotante, mientras que sus reglas escritas, «Entreno» y «Clientes» conservan lo anterior (radio 16, línea fina, «sin sombras»).
El usuario eligió el 2026-12-30 empezar por esta base y dejar los widgets para después.

## Decisión

**1. Manda el aspecto nuevo**, el de «Hoy» y «Ficha», en toda la app. Sustituye al punto 3 del ADR 0020 («Sin sombras»).

**2. Profundidad por tema.** `theme.elevation` pasa a `themes.ts` y es un `boxShadow`: en claro, una sombra suave; en oscuro, donde una sombra no se ve, un filo claro por dentro. Nivel 1, tarjeta; 2 y 3, lo que flota.

**3. Tarjetas de radio 24 sin borde** (`Card`, `RowList` y los recuadros de filas). En las listas virtualizadas cada fila es una tarjeta suelta: `<ListItem card>`, con 8 dp entre filas en lugar de una línea.

**4. Botones en píldora**, con `icon` opcional delante del texto. Los campos siguen con radio 12: el diseño no los cambia.

**5. Iconos** (`<Icon name>`): los 41 del diseño, con sus nombres, en `icon-paths.ts`, dibujados con `react-native-svg`, que ya estaba (ADR 0050). La mayoría son de Lucide (ISC; el aviso va en el fichero).
**Siempre son decorativos**: el lector de pantalla no los ve y lo que significan va en el texto o en el nombre del control.

**6. Barra de pestañas flotante** (`FloatingTabBar`), con las pestañas de siempre (ADR 0017), no las del diseño, que no coinciden. La activa lleva su nombre sobre un tinte; las demás, solo el icono.

- **Ocupa su sitio debajo de la pantalla**, como en «Ficha», y no encima del contenido, como en «Hoy». Así el final de una lista o de un formulario no queda tapado y ninguna pantalla tiene que reservar hueco.
- Si el nombre de la activa no cabe (letra grande en una pantalla estrecha) queda su icono. No se pierde: está en la cabecera y el lector de pantalla lo dice siempre. Cambia el punto 4 del ADR 0099 para las pestañas.

## Consecuencias y límites

- Los nombres de las pestañas inactivas ya no se ven: hay que reconocer el icono. Es lo que pide el diseño; si en la beta cuesta, se vuelven a escribir en `FloatingTabBar`.
- Android pinta `boxShadow` desde la versión 9 y el filo interior desde la 10. En una más antigua la tarjeta se distingue solo por su tono; la sombra es decorativa.
- **No está hecho**: el fondo de puntos, los widgets de «Hoy» y de la ficha, las pestañas en píldora de la ficha, las animaciones, la háptica y la hoja inferior.
- La landing (`web/`) no cambia.
- **Falta verlo en un móvil real** con TalkBack.
