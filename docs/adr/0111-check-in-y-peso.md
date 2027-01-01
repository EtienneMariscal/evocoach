# 0111 · Check-in y peso: «−» y «+», escala en casillas y media de 7 días

- **Estado**: Aceptada
- **Fecha**: 2027-01-01
- **Tarea relacionada**: sigue al ADR 0104. Solo la app: sin migración, sin dependencias y sin módulos nativos. Amplía los ADR 0050 (peso) y 0066 (formulario de check-in).

## Contexto

Registrar el peso o una cifra del check-in era siempre teclearla; la escala eran botones de distinto ancho; y la gráfica unía cada peso con el siguiente, así que las subidas y bajadas de un día tapaban lo que pasa de verdad. El diseño pone
«−» y «+» a los lados de una cifra grande, la escala en casillas iguales y, en la gráfica, los días como puntos y la media de 7 días como línea.

## Decisión

**1. `StepperInput`: la cifra se escribe o se ajusta.** En el peso, de décima en décima. En una pregunta numérica, de uno en uno, o por décimas si lo escrito lleva decimales, porque la pregunta no dice su paso. Nunca se sale de los
límites, y al llegar a uno su botón se desactiva. Al pulsar, el lector de pantalla dice el valor que queda.

**2. El peso no sale ya escrito.** El diseño enseña el último. Aquí el campo está vacío y el primer toque parte del último peso anterior a ese día (o del de ese día, si se corrige): un peso ya escrito se guardaría sin mirarlo.
«Anterior: 68,8 kg» va debajo.

**3. La escala sigue siendo de 1 a 10**, en dos filas de cinco casillas (`ScaleInput`), con «7 de 10» junto a la pregunta. El diseño usa 1–5 con una palabra por valor: la base fija 1–10, hay respuestas guardadas y las preguntas las escribe
cada profesional, así que no hay palabras que valgan para todas.

**4. La línea del peso es la media de 7 días** (`buildWeightChart().trend`): en cada registro, la media de los que hay en sus siete días. Los registros van como puntos neutros, y la cuadrícula se quita. La media se dice también en texto y en
la frase del lector de pantalla. Si no hay dos registros en una misma semana, la media sería el propio registro y la gráfica queda como estaba. La ven el cliente y su profesional; las medidas, que se toman de tarde en tarde, no la llevan.

## Consecuencias y límites

- Los puntos van en el tono de borde que se ve (3:1), no al 35 % como en el diseño: con ese tono no se distinguirían del fondo.
- A 320 dp de ancho no caben cinco casillas de 48 dp y la escala usa tres filas.
- «−» y «+» no repiten al mantenerlos pulsados: para un cambio grande se escribe la cifra.
- **Del diseño quedan fuera** la vibración (exige un módulo nativo y otra build) y el dibujo animado de la línea.
- **Falta verlo en un móvil real**, también con TalkBack.
