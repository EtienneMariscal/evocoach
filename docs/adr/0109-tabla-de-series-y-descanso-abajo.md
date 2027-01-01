# 0109 · El entreno: tabla de series y descanso fijo abajo

- **Estado**: Aceptada
- **Fecha**: 2026-12-31
- **Tarea relacionada**: sigue al ADR 0104. Solo la app: sin migración, sin dependencias y sin módulos nativos. Cambia los ADR 0052 y 0054 en lo que se dice abajo.

## Contexto

Cada serie ocupaba una ficha con tres campos y uno o dos botones: cuatro series no cabían en una pantalla. El diseño las pone en una tabla (serie, anterior, kg, repeticiones y hecha) y deja el descanso fijo abajo,
cerca del pulgar.

## Decisión

**1. Una fila por serie** (`SetTableRow`): número, lo de la última vez, kg, repeticiones, RPE y una casilla. El diseño no trae el RPE, pero la app lo guarda y el profesional lo pide: se queda.

**2. La casilla hace lo que toca.** Guarda la serie; si se ha corregido una guardada, guarda los cambios; y si está guardada tal cual, o se ha dejado en blanco, pregunta si borrarla. La fila guardada se ve por el relleno
de la casilla y el fondo, y el nombre de la casilla lo dice («Serie 1 de Press banca guardada. Borrarla»). Al corregirla deja de estar marcada: lo que se ve marcado es lo guardado.

**3. «Anterior» va en cada serie, y pulsarla la escribe en los campos.** No la guarda. El diseño enseña los campos ya rellenos; se mantiene la decisión de no rellenarlos solos (ADR 0054), porque un toque de más guardaría
algo que no se ha hecho. Bajo el ejercicio queda solo el día de la última vez.

**4. Con la letra grande no hay tabla.** Por encima del 115 %, o en pantallas de menos de 360 dp, cada serie va en su ficha de antes (`SetRow`), con los campos etiquetados y los botones con texto. Las dos usan
`useSetEditor`: se guarda, se corrige y se borra igual.

**5. El descanso, fijo bajo la lista**, con «−15 s», «+15 s», «Saltar» y una barra con lo que queda. No sale si no hay ninguno en marcha. Lo demás no cambia: empieza al guardar una serie nueva con descanso y se cuenta contra el
reloj.

## Consecuencias y límites

- Si la última vez se hicieron más series que las que hay ahora en la tabla, las de más no se ven hasta añadir una fila.
- **Del diseño quedan fuera**: un ejercicio por pantalla con «Siguiente ejercicio», el tiempo transcurrido, y el modo entreno de botones grandes con la pantalla siempre encendida (este último exige un módulo nativo y otra
  build). Los récords, por decisión del usuario.
- El descanso sigue sin avisar con la app en segundo plano.
- **Falta verlo en un móvil real**: el teclado con la barra abajo, y TalkBack.
