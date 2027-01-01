# 0110 · El entreno, un ejercicio cada vez

- **Estado**: Aceptada
- **Fecha**: 2027-01-01
- **Tarea relacionada**: sigue al ADR 0109. Solo la app: sin migración, sin dependencias y sin módulos nativos. Cambia el ADR 0052 en que la sesión ya no enseña todos los ejercicios en una lista.

## Contexto

Con los ejercicios en una lista larga había que buscar por dónde se iba. El diseño enseña uno por pantalla, dice «Ejercicio 3 de 6», lleva el tiempo de entreno y deja «Siguiente ejercicio» fijo abajo.

## Decisión

**1. Se ve un ejercicio cada vez** (`ActiveWorkout`), con «Ejercicio 3 de 6», una barra por tramos y el tiempo que se lleva. «Siguiente ejercicio» va fijo abajo, con un botón a su lado para volver al anterior. Al pasar, la pantalla sube
arriba y el lector de pantalla dice a qué ejercicio se ha llegado. Nunca se pasa solo: completar las series no cambia de ejercicio.

**2. Los demás ejercicios siguen montados, ocultos.** Lo escrito sin guardar y las filas añadidas siguen ahí al volver. Montar solo el visible perdería lo escrito al pulsar «Siguiente».

**3. Un entreno se abre por el primer ejercicio al que le faltan series** de las que tocaban (`startExercise`), o por el último si no falta ninguna. No se guarda por cuál se iba: se deduce de lo registrado.

**4. Terminar y descartar, desde cualquier ejercicio**, al final de la pantalla: quien corta antes de tiempo no tiene que recorrerlos todos. El botón principal es «Siguiente ejercicio» y, en el último, «Terminar entreno».

**5. El tiempo se cuenta contra la hora de inicio** (`elapsedSeconds`), así que incluye lo que pasó con la app cerrada. Se para en 24 h, el máximo con el que se puede terminar.

**6. Con la letra grande o en pantallas estrechas** (las mismas que no llevan tabla), los botones de pasar van con el contenido y no fijos: junto al descanso se comerían la pantalla.

## Consecuencias y límites

- Quien se salta un ejercicio y sale vuelve a ese, no a donde estaba.
- Para ir de un ejercicio a otro lejano hay que pasar por los de en medio.
- **Del diseño quedan fuera**: «Terminar» en la cabecera, la miniatura del ejercicio y el modo entreno de botones grandes con la pantalla siempre encendida (exige un módulo nativo y otra build).
- **Falta verlo en un móvil real**: el teclado con los botones fijos abajo, y TalkBack.
