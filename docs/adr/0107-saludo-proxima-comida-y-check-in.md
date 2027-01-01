# 0107 · El resto de «Hoy»: saludo, próxima comida y check-in pendiente

- **Estado**: Aceptada
- **Fecha**: 2026-12-31
- **Tarea relacionada**: completa el ADR 0105. Solo la app: sin migración, sin dependencias y sin módulos nativos.

## Contexto

Del diseño de «Hoy» faltaban el saludo con la fecha, el check-in por responder y «Próxima comida». El check-in solo se veía entrando en su pestaña.

## Decisión

**1. El saludo usa el estado del alta.** `readState` lee también `full_name` de la propia fila de `profiles`: la navegación ya hace esa lectura para abrir la zona, así que no hay otra consulta y sale sin red. Se dice solo
la primera palabra del nombre. `fullName` es opcional en `OnboardingState`: una caché guardada por una versión anterior no lo lleva, y entonces dice «Hola» hasta releerlo.

**2. «Próxima comida» es la primera con alimentos después de la última marcada.** La dieta no guarda horas, así que no se enseña ninguna ni se adivina con el reloj: manda el orden. Una comida saltada no vuelve a salir. Al
marcar la última, la tarjeta desaparece.

**3. La tarjeta informa, no marca.** Un botón de «hecha» quedaría en el mismo sitio al pasar a la siguiente comida, y un toque doble marcaría dos. Se marca en la lista, donde también se desmarca.

**4. Va justo debajo del anillo**, no detrás del check-in como en el diseño: allí quedaría pegada a la lista de comidas, que el diseño no tiene en esta pantalla, y repetiría lo que hay debajo.

**5. El check-in lo pone la ruta** (prop `checkin`, `PendingCheckinCard`) y abre el formulario. Dice cuántas preguntas tiene y de qué día es; el diseño decía cuánto se tarda y cuándo vence, y la app no sabe ninguna de las dos cosas.
Con dieta va tras el peso; sin ella, tras el aviso de la dieta. Sin check-in, o si falla su lectura, no ocupa sitio: el fallo está en su pestaña.

## Consecuencias y límites

- «Hoy» hace una lectura más: la del check-in, la misma de su pestaña y con la misma caché.
- El nombre de pila sale mal en nombres compuestos («María del Carmen» → «María»). La app no guarda el nombre aparte.
- La cabecera sigue diciendo «Hoy» encima del saludo: lleva la insignia de sincronización.
- Del diseño quedan fuera la racha (la descartó el usuario), el acceso al perfil (ya es una pestaña), «Actividad» (la app no la mide) y el entreno dentro de la primera tarjeta. El anillo no se anima.
- **Falta verlo en un móvil real** con TalkBack.
