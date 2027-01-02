# 0112 · La app no pide permiso para medir el uso

- **Estado**: Aceptada
- **Fecha**: 2027-01-02
- **Tarea relacionada**: T9.8 y T9.1. Solo la app y los textos: sin migración, sin dependencias y sin módulos nativos. Cambia el punto 3 del ADR 0016 y el punto 6 del ADR 0082.

## Contexto

El alta pedía un permiso opcional, «Permito medir el uso de la app», y la pantalla de Privacidad dejaba retirarlo. Estaba pensado para PostHog, que no se ha llegado a usar: el ADR 0100 lo deja para después de la beta, porque los
objetivos ya salen de recuentos en la base. El permiso no servía para nada, y la política de privacidad tenía que explicar que se pregunta algo que no se hace.

Un consentimiento tiene que ser para un fin concreto y explicado (art. 4.11 y 7 del RGPD). Recogerlo «por si acaso» no valdría después: cuando se sepa qué se mide y con qué proveedor, habrá que preguntarlo otra vez.

## Decisión

**1. Ni el alta ni Privacidad lo piden.** `CONSENT_PURPOSES` se queda en cuatro finalidades: términos, política, datos de salud y fotos. Al cliente le queda un permiso opcional, el de las fotos.

**2. Al profesional no le queda ninguno que cambiar.** El de los datos de salud y el de las fotos son de sus clientes, y los términos y la política hacen falta para tener cuenta. Sus textos dejan de hablar de elegir o de cambiar permisos:

| Dónde                 | Qué ve ahora el profesional                                                         |
| --------------------- | ----------------------------------------------------------------------------------- |
| Último paso del alta  | Las dos casillas obligatorias, sin un apartado «Opcionales» vacío                   |
| Tarjeta de Ajustes    | «Ver mi privacidad», en lugar de «Ver mis permisos»                                 |
| Pantalla Privacidad   | Lo que aceptó y cuándo, la copia de sus datos y el borrado de la cuenta             |

**3. La base no cambia.** El valor `analytics` sigue en `consent_purpose`. Las versiones de la app ya repartidas lo mandan en el alta: si la base lo rechazara, no se podría terminar. Las respuestas guardadas se quedan, porque
`consents` solo admite filas nuevas; se borran con la cuenta, y salen en la copia de los datos.

## Consecuencias y límites

- Una respuesta antigua, también la que quede en la caché del móvil, no se enseña en ningún sitio.
- Los recuentos del ADR 0100 siguen igual: nunca han dependido de este permiso, no salen de la base y no dicen quién es nadie. La política los cuenta aparte.
- Si algún día se mide el uso, hará falta otro ADR, decirlo en la política, subir `POLICY_VERSION` y volver a preguntar. Las respuestas de ahora no sirven.
- **Falta verlo en un móvil real.**

## Alternativas consideradas

| Alternativa                                            | Por qué no                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Dejarlo y explicarlo en la política                    | Pide una decisión que no cambia nada, y obliga a contar en la política algo que no se hace             |
| Quitarlo también de la base                            | Rompería el alta en las versiones repartidas, y Postgres no quita un valor de un enum sin rehacer el tipo |
| Ocultar al profesional la pantalla de Privacidad       | Ahí están la copia de sus datos y el borrado de la cuenta                                              |
