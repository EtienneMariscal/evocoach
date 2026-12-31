# 0020 · Identidad visual de la app: el sistema de diseño de Claude Design

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: plan §16 («cuando entregues la estética»), sobre ADR 0006 (T2.1) y T2.2

## Contexto

ADR 0006 dejó los tokens del tema con valores de **placeholder neutro** a la espera de la estética, y el plan §16 estima
volcarla en cuatro pasos: tokens, primitivas, pantallas y re-verificación de contraste. La estética ya existe: el proyecto de
Claude Design «evocoach Sistema» (v0.1, 24 nov 2026), con tokens (`evocoach-tokens.css` y `.json`), 14 componentes y
pantallas de ejemplo en oscuro (el modo principal) y en claro. La landing (TW.3, ADR 0019) ya usa los mismos valores en
`web/src/styles/tokens.css`.

Lo que se sabe del diseño (leído el 2026-12-02) y choca con lo que había:

- **Color**: dos acentos en claro (`#0A8FB0` para gráficos e iconos, `#06607A` para texto y botones) y uno en oscuro
  (`#D4FF3A`). Trae colores translúcidos (borde del 8 %, tinte del 10 %, velo, progreso neutro al 70 %) y no trae color de
  información ni colores `on…` de los estados.
- **Tipografía**: Space Grotesk (titulares y números) e Inter (texto), 8 estilos, algunos con interlineado 1,0 (el número
  de 56). El plan fijaba 7 roles con interlineado ≥ 1,25.
- **Espaciado**: escala 4, 8, 12, 16, **20**, 24, 32, **40**, 48; el plan fijaba 0…64 sin 20 ni 40, y ya la usan pantallas.
- **Sin sombras**: la elevación es tono de superficie y, en claro, una línea de 1 px.
- **Densidad**: cliente «aireado» (margen 20, relleno 20, separación 16) y profesional «denso» (16, 12–16, 12).
- **Contraste**: el diseño mide sus propios pares, pero no el borde de un campo (usa la línea fina del 8 %, 1,26:1) ni el
  rojo de error sobre el fondo de pantalla en claro (`#D6382B` da 4,39:1).

## Decisión

1. **Los valores del diseño van en `src/ui/theme` y en ningún otro sitio.** Se cambian `tokens.ts` y `themes.ts`; las
   pantallas no cambian porque los nombres semánticos y de rol se conservan.
2. **Se amplían los tokens sin renombrar ninguno.**
   - Colores: `bg.subtle` (campos, chips, fila pulsada; es la «superficie elevada» del diseño), `bg.placeholder`,
     `bg.scrim`, `border.subtle` (la línea fina decorativa), `brand.accent` (el acento de gráficos) y `brand.tint`,
     y el grupo `progress` (`track`, `fill`). `bg.raised` es la hoja inferior del diseño.
   - Tipografía: se añaden los roles `numberLarge`, `secondary` y `button`; `display` pasa a ser el «número hero» de 56 y
     deja de ser un encabezado para el lector de pantalla. Cada rol lleva la **cara** exacta (`SpaceGrotesk_600SemiBold`,
     `Inter_400Regular`…) y **no** `fontWeight`: con una fuente propia, Android sintetizaría negrita encima.
   - Radios: `sm` 8, `md` 12, `lg` 16 y el nuevo `xl` 24. Movimiento: `press` y `fill` y la curva ease-out del diseño.
     Tamaños: objetivos de 56 y 64 dp para el registro de entreno. `opacity` (0,6 y 0,85) y `scale.pressed` 0,98.
   - **Densidad**: un grupo `density` (`client`, `pro`) en lugar de ampliar la escala de espaciado: el 20 solo aparece ahí
     y así no se desplaza el significado de `space[5]`…`space[8]`, que las pantallas ya usan. `Screen` y `Card` la reciben
     con la prop `density` (por defecto `client`); las pestañas del profesional usan `pro`.
3. **Sin sombras.** _(Sustituido por el ADR 0104.)_ `elevation` conserva sus cuatro niveles (para no cambiar el API) pero todos son planos; el nivel se
   expresa con `bg.surface`/`bg.raised` y `border.subtle`.
4. **Fuentes en tiempo de ejecución**, con `expo-font` y los paquetes `@expo-google-fonts/inter` y
   `@expo-google-fonts/space-grotesk` (OFL 1.1), importando **cada peso por su ruta** (cinco ficheros, ≈ 0,6 MB; el índice del
   paquete traería ≈ 8 MB). No se usa el plugin de configuración, que cambia la huella nativa y pediría un build nuevo del
   cliente de desarrollo (ADR 0013). `useAppFonts` las carga y `SessionGate` (prop `assetsReady`) no quita la pantalla de
   carga nativa hasta tenerlas **y** saber si hay sesión. Si fallan, la app arranca con la fuente del sistema.
   `expo-asset` pasa a dependencia directa porque `expo-font` lo necesita y estaba anidado bajo `expo`, donde no se resuelve.
5. **La prueba de contraste lee `rgba()`** y compone el color translúcido sobre su superficie (los pares de fondo
   translúcido dicen sobre cuál, con `over`). Todo color nuevo declara sobre qué fondo se usa o consta en
   `CONTRAST_EXEMPT` con su motivo (hoy `bg.scrim` y `border.subtle`).
6. **Dos desviaciones del diseño, por accesibilidad**, y un hueco:
   - **`border.default` ≠ `border.subtle`.** El diseño pinta el borde de un campo con la línea fina (1,26:1). WCAG 1.4.11
     exige ver el límite de un campo, así que `Input` y `Checkbox` usan `border.default` (≥ 3:1: `#6B7280` en oscuro,
     `#7B8290` en claro, de la misma familia de grises) y la línea fina queda para tarjetas, separadores, pestañas y botones
     con texto, que se identifican por su etiqueta.
   - **`feedback.danger` en claro es `#D3362A`**, no `#D6382B`: el original da 4,39:1 sobre el fondo de pantalla y el texto de
     error tiene que dar 4,5. Es el cambio mínimo y no se aprecia.
   - **`feedback.info` no existe en el diseño**: es neutro, igual que el texto secundario (el diseño reserva el acento para
     el botón primario, la pestaña activa, el progreso completado, la tendencia y los hitos). Los colores `on…` de los
     estados son el fondo de la pantalla (oscuro) o blanco (claro).

## Alternativas descartadas

| Opción | Por qué no |
| ------ | ---------- |
| Ampliar `space` con 20 y 40 y renumerar | Desplaza `space[5]`…`space[8]` en todas las pantallas sin que ninguna prueba lo note; el 20 solo es de la densidad del cliente. |
| Un rol tipográfico por cada nombre del diseño (`hero`, `screenTitle`…) | Obliga a tocar todas las pantallas; los nombres del plan se conservan y el diseño se mapea a ellos. |
| Fuentes con el plugin de `expo-font` | Cambia la huella nativa: pide un build de EAS (cuota de 15, ADR 0013) sin ganar nada visible. Se reevalúa con el siguiente build nativo, que permite mostrar el texto de la pantalla de carga con la fuente del diseño. |
| Importar las fuentes desde el índice del paquete | Mete todos los pesos y estilos (≈ 8 MB de Inter) en el paquete de la app. |
| Usar la línea fina del diseño también en los campos | Un campo vacío no se distinguiría del fondo (1,26:1): falla WCAG 1.4.11. |
| Dejar `#D6382B` | El texto de error en claro queda por debajo de 4,5:1 sobre el fondo de pantalla. |

## Consecuencias

- La app cambia de aspecto sin tocar ninguna pantalla (solo las pestañas del profesional pasan a `density="pro"`). La prueba
  de contraste pasa de 42 a 64 pares por tema, con las dos excepciones documentadas.
- **No está hecho**: los iconos del diseño (línea de 24 px, trazo 1,75) necesitan `react-native-svg`, una librería nativa que
  pide un build nuevo del cliente; las pestañas siguen sin icono (`tabBarIcon: () => null`). Tampoco la háptica, los
  componentes propios del diseño (anillo de kcal, barras de macros, fila de serie, temporizador, hoja inferior, comparador de
  fotos), que llegan con las features que los usan, ni el icono, el fondo del icono adaptable y la pantalla de carga nativa,
  que siguen siendo los de la plantilla de Expo (`#208AEF`, `#E6F4FE`) hasta el siguiente build nativo y hasta tener el logotipo.
- Falta revisar el resultado **en un Android real** con fuente grande y TalkBack (CLAUDE.md lo pide una vez por hito): las
  pruebas comprueban valores, no cómo se ve ni cómo suena.
- Si el diseño cambia, se actualizan `tokens.ts`, `themes.ts` y, si es un color nuevo, `contrast.ts`; la prueba dice qué par
  falla. La landing (`web/`) tiene su copia de los valores: un cambio de color afecta a las dos.
