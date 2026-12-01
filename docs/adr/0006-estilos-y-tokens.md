# 0006 · Estilos y tokens de tema

- **Estado**: Aceptada
- **Fecha**: 2026-12-01
- **Tarea relacionada**: T2.1

## Contexto

La estética de la app se define aparte y tiene que poder aplicarse sin tocar pantallas (plan §16). Eso exige que todo estilo
salga de **tokens semánticos** y que haya tema claro y oscuro. El plan proponía **Unistyles v3** si un spike de una hora
pasaba, y, si no, `StyleSheet` con un contexto que ofrezca la misma forma `createStyles(theme => …)`.

Lo que dice la documentación de Unistyles v3 (versión 3.9.0, consultada el 2026-12-01):

- Lleva **código nativo propio** (`react-native-nitro-modules`): no funciona en Expo Go y exige un **build de desarrollo
  nuevo** (la huella nativa cambia). Con la cuota de EAS (15 builds de Android, ADR 0013) y sin permiso para lanzar
  builds, el spike en el móvil no se ha podido hacer.
- Exige la Nueva Arquitectura, React Native ≥ 0.85 y Expo SDK ≥ 56: **lo cumplimos** (SDK 58, RN 0.88).
- En Expo pide envolver la configuración de Metro con `withUnistylesConfig` (el proyecto no tiene `metro.config.js`) y un
  punto de entrada propio (`index.ts` que importa `expo-router/entry` y después su configuración).
- Para Jest aporta unos mocks que **solo usan el primer tema**: no se puede probar en Jest que cambiar de claro a oscuro
  cambia los estilos (la documentación recomienda hacerlo con E2E).
- Es compatible con React Compiler y con Expo Router.

El MVP no tiene pantallas con tantos componentes por tema como para que el coste de re-renderizar al cambiar de tema se
note, y el tema solo cambia cuando el usuario lo pide o el sistema pasa de claro a oscuro.

## Decisión

1. **`StyleSheet` de React Native más un contexto**, sin dependencias nativas. Los estilos se declaran con
   `createStyles((theme) => ({ … }))` y se usan con el hook que devuelve (`const styles = useStyles()`).
2. Los tokens viven en `src/ui/theme`: `tokens.ts` (lo que no cambia con el tema: espaciado, radios, tipografía,
   elevación, movimiento, tamaños, estados), `themes.ts` (los colores semánticos de `light` y `dark`, con exactamente la
   misma forma) y `ThemeProvider` (preferencia `system | light | dark`, avisa a los componentes nativos con
   `Appearance.setColorScheme` y expone «reducir movimiento»). La persistencia de la preferencia la pone quien monta el
   proveedor (T2.12).
3. **Se hace cumplir en el CI**: ESLint prohíbe colores y espaciados, radios y tamaños de letra literales fuera de
   `src/ui/theme` (regla 7 de CLAUDE.md), y una prueba de Jest comprueba el contraste WCAG 2.2 AA de cada par de colores de
   los dos temas (4,5:1 para texto y 3:1 para bordes y gráficos). Todo color nuevo tiene que declarar sobre qué fondo se
   usa, o la prueba falla.
4. Los valores de color y tipografía actuales son **un placeholder neutro**: la estética real cambia solo `tokens.ts` y
   `themes.ts`.

## Alternativas descartadas

| Opción | Por qué no (ahora) |
| ------ | ------------------ |
| Unistyles v3 | Cumple los requisitos de versión, pero añade una librería nativa (otro build de la cuota), cambia el punto de entrada y la configuración de Metro, y sus mocks de Jest no permiten probar el cambio de tema. El spike no se ha ejecutado por eso; se reevalúa si la auditoría de rendimiento (T10.2) muestra un coste real al cambiar de tema o si hace falta algo que solo ofrece (puntos de ruptura, variantes). |
| NativeWind (Tailwind) | Más superficie y dependencias, y las clases con valores literales chocan con la regla de tokens. |
| Tamagui | Pesado para lo que se necesita; trae su propio compilador y sistema de componentes. |

## Consecuencias

- Sin dependencias nuevas: funciona en Expo Go, en el dev client ya instalado y en Jest, y el cambio de tema se prueba
  con pruebas unitarias.
- Cada componente con estilos suscribe el contexto del tema y se vuelve a pintar al cambiar de tema; el coste es ínfimo con
  las pantallas del MVP. La hoja de estilos se crea una vez por tema y se reutiliza.
- El API es un **hook** (`useStyles()`), no una hoja estática como la de Unistyles (`StyleSheet.create(theme => …)`). Si
  algún día se cambia a Unistyles, cambia la implementación de `createStyles` y la forma de cada hoja, pero no los tokens,
  los temas ni los nombres semánticos.
- Los componentes nuevos (T2.2) tienen que usar `createStyles`, `theme.space`, `theme.radius`, `theme.typography` y los
  colores semánticos; no hay otra puerta para un valor visual.
