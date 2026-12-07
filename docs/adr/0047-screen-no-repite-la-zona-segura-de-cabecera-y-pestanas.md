# 0047 · `Screen` no repite la zona segura que ya cubren la cabecera y la barra de pestañas

- **Estado**: Aceptada
- **Fecha**: 2026-12-05
- **Tarea relacionada**: arreglo hallado al revisar la build `preview` en un Android real (POCO, HyperOS, Android 13, barra de navegación de tres botones)

## Contexto

`Screen` (`src/ui/primitives/Screen.tsx`) envuelve cada pantalla en un `SafeAreaView` de `react-native-safe-area-context` con
los cuatro lados por defecto, y ninguna pantalla pasaba `edges`. En el móvil, dentro de las pestañas, el contenido tenía **90 px
de más bajo la cabecera** (la barra de estado) y una **franja muerta de 130 px sobre la barra de pestañas** (la barra de
navegación del sistema) donde el contenido se cortaba de golpe: en Ajustes, «Cerrar sesión» salía partido por la mitad.

La causa está en la librería (5.11.1): el `SafeAreaView` nativo calcula los márgenes con la ventana entera
(`getSafeAreaInsets(providerView, …)`), no con el sitio que ocupa. La cabecera y la barra de pestañas de react-navigation ya
cubren esas zonas, así que se sumaban dos veces. Jest no lo veía: los márgenes son 0 sin pantalla real.

## Decisión

1. **`Screen` deduce sus lados** (`screen-edges.ts`): quita `top` si hay una cabecera de navegación por encima y `bottom` si hay
   una barra de pestañas por debajo; siempre protege `left` y `right`. Una pestaña queda con los lados, una pantalla de pila con
   cabecera conserva `bottom` (nada cubre la barra de navegación) y las pantallas sin cabecera (acceso, alta, anclas) siguen con
   los cuatro. `edges` explícito en `Screen` sigue mandando.
2. **Se lee de los mismos contextos que usa react-navigation** para colocar su contenido: `HeaderShownContext` (cabecera propia o
   de un navegador padre) y `BottomTabBarHeightContext` (> 0 con la barra abajo). Así lo deciden solas las pantallas
   compartidas (la lista de alimentos sirve a la pestaña Biblioteca y al selector de una pila) y los estados de error, sin tocar
   las ~30 llamadas a `Screen`.
3. **Import de un módulo interno**: Expo Router 58 lleva react-navigation incrustado y no exporta esos contextos, así que se
   importan de `expo-router/build/react-navigation/…`. Está contenido en `screen-edges.ts`. Si una versión nueva los mueve,
   la app no arranca en Jest y falla `src/__tests__/screen-safe-area.test.tsx`, que monta la app real y comprueba los lados de una
   pestaña de cada rol, de una pantalla de pila con cabecera y de una sin cabecera.

## Consecuencias

- Sin comprobar todavía en el móvil: hace falta una build nueva. Tras ella, en Ajustes el botón «Cerrar sesión» debe verse entero
  y el contenido debe empezar justo bajo la cabecera y acabar justo sobre la barra de pestañas.
- Las pantallas de pila del profesional (ficha, plan, formularios) se ven afectadas igual que las pestañas; solo se ha
  comprobado por Jest, no en el móvil.
- Al actualizar el SDK de Expo hay que volver a comprobar los dos imports (`npx expo install --fix` no los avisa).

## Alternativas descartadas

| Opción                                                    | Por qué no                                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Pasar `edges` a mano en cada `Screen`                     | ~30 sitios y pantallas compartidas entre pestaña y pila: se desajustaría y no avisaría nadie.                      |
| `edges={['left','right']}` en todas                       | Las pantallas sin cabecera (acceso, alta, error de zona) quedarían bajo la barra de estado.                       |
| Medir con `onLayout` y restar el margen desde JS          | Un salto visible de 90 px en cada pantalla al montarse y más estado por pantalla.                                 |
| Cambiar la librería o fijar la versión anterior           | No se sabe si la anterior calculaba otra cosa y bloquea la actualización de Expo (las versiones las fija el SDK). |
