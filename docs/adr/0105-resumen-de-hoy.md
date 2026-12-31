# 0105 · El resumen de «Hoy»: anillo del día, semana y peso

- **Estado**: Aceptada
- **Fecha**: 2026-12-31
- **Tarea relacionada**: sigue al ADR 0104. Solo la app: sin migración, sin dependencias y sin módulos nativos. Amplía el ADR 0045.

## Contexto

En el diseño, «Hoy» abre con tres tarjetas: lo que queda del día, la semana y el peso. La app enseñaba solo la lista de comidas y el entreno. El usuario eligió el 2026-12-31 estas tres, sin racha ni récords, y dejó los
widgets de fuera de la app (pantalla de inicio o de bloqueo) para una fase más avanzada.

## Decisión

**1. El anillo compara lo marcado con lo que SUMA la dieta de hoy, no con el objetivo diario del plan.** Una dieta puede quedarse un 5 % por debajo de su objetivo sin que la app avise (ADR 0037): con el objetivo, tras la última
comida el anillo pediría 100 kcal que no están en ningún plato. Así, todo hecho es siempre un anillo completo. Como consecuencia no hay estado de «exceso», y al cliente no se le enseña el objetivo.

**2. Una comida cuenta entera cuando está marcada como hecha.** No hay registro por alimento. Las cifras se redondean a enteros antes de restar, para que lo que queda cuadre a la vista. Marcar cambia el anillo al instante, también sin red.

**3. La semana y el peso los une la ruta** (`src/app/client/(tabs)/index.tsx`, prop `summary`): `week` ya importa de `today` y al revés sería un ciclo. La semana sale de `useWeek`, la misma cuenta que «Plan».

- El círculo de cada día lleva un visto si entrenó, una luna si descansa y el número en los demás. La luna solo sale con días de entreno fijos: con cuota semanal ningún día es «de descanso».
- La barra de debajo se llena con las comidas hechas. La lista entera se lee como una frase por día.

**4. El peso solo aparece si ya hay alguno**, sin color según suba o baje (R11). Pesarse no es algo que deba pedir la pantalla de cada día.

**5. Orden.** Con comidas hoy: el día, la semana, el peso, las comidas, el entreno y, al final, «Tu profesional». Sin ellas, «Tu profesional» (o cómo vincularse) sigue primero.

**6. Son resúmenes: sin datos no ocupan sitio**, tampoco si falla su lectura. El fallo y su «Reintentar» están en «Plan» y en «Progreso». El del día no se pinta mientras no se sabe qué hay marcado: diría que no ha comido nada.

## Consecuencias y límites

- «Hoy» hace tres lecturas más al abrirse (marcas de ocho días, entrenos terminados y pesos). Son las de «Plan» y «Progreso», que ya las encuentran hechas.
- La casilla de las comidas queda más abajo: hay que desplazarse para marcar.
- Del diseño de «Hoy» faltan el saludo, el check-in pendiente, «Próxima comida» y el entreno dentro de la primera tarjeta. El anillo no se anima.
- **Falta verlo en un móvil real** con TalkBack.
