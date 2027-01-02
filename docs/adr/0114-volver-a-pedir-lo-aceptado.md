# 0114 · Volver a pedir lo aceptado cuando cambia

- **Estado**: Aceptada
- **Fecha**: 2027-01-02
- **Tarea relacionada**: T9.1. Sin migración, dependencias ni módulos nativos.

## Contexto

La app guarda qué versión de los términos, de la política y de cada permiso aceptó cada persona, pero no la comparaba con la actual: quien ya tenía cuenta se quedaba para siempre con la que aceptó en el alta. Los dos textos prometen lo contrario. Y hace
falta ya: las cuentas de las pruebas aceptaron una versión provisional (`0.1`).

## Decisión

**1. Cada finalidad lleva su versión** (`CONSENT_VERSIONS`, en vez de una `POLICY_VERSION` para todo). Así, un cambio en los términos no obliga a volver a pedir el permiso de los datos de salud.

**2. Solo el primer número vuelve a preguntar.** De `1.0` a `2.0` se pregunta; de `1.0` a `1.1` (una errata), no. Se compara si lo aceptado es anterior, no si es distinto: con dos móviles y una app sin actualizar en uno, no se pregunta una y otra vez.

**3. Hasta contestar, la app no deja pasar.** Es una zona aparte (`/renewal`), como la de la cuenta que se borra. Nada sale marcado, y cada texto tiene su enlace debajo.

- Términos y política: hay que aceptarlos para seguir. Es lo que dicen los términos.
- Permisos (datos de salud y fotos): solo se preguntan a quien los había dado. Sin marcar, quedan retirados, con las consecuencias de siempre. Si son los de salud, se avisa antes, porque termina el vínculo.
- Quien no esté de acuerdo puede llevarse una copia de sus datos, borrar la cuenta o cerrar la sesión.

**4. Si no se puede guardar, se deja seguir.** Sin red, o si falla el envío, sale «Seguir de momento», y se vuelve a preguntar al abrir la app otra vez. Un cliente puede estar a mitad de un entreno en un gimnasio sin cobertura, y un fallo del servidor no puede
dejar a todos fuera.

**5. Lo aceptado se lee con el perfil**, en la misma consulta que ya decide la zona. No añade espera al abrir la app ni deja ver un instante la zona antes de cerrarla. Si no se sabe (una caché de antes), no se pregunta.

**6. Sin constancia de haber aceptado los términos o la política, se piden.** El alta siempre la deja, así que solo pasa con cuentas creadas a mano.

## Consecuencias y límites

- **Se pregunta al actualizar la app**, no al publicar la web: la versión va en el código. Quien no actualice no lo ve.
- Una prueba (`__tests__/legal-versions.test.ts`) falla si se aprueba o cambia de versión una página legal y la app sigue con otra.
- **No avisa con 30 días**, que es lo que prometen los términos para los cambios importantes. Para eso hay que poder escribir a todas las cuentas, y aún no se puede.
- La base no exige la versión: guarda la que manda la app, y los permisos siguen valiendo hasta que se contesta.
- **Falta verlo en un móvil real.**

## Alternativas descartadas

| Opción | Por qué no |
| ------ | ---------- |
| Un aviso que se pueda cerrar | Se podría usar la app para siempre sin aceptar, y no quedaría constancia |
| La versión en la base (`app_config`) | Preguntaría sin actualizar la app, pero los textos de los permisos van dentro de la app: se aceptaría uno que no se ha visto |
| Dar por aceptado a quien sigue usando la app | El consentimiento tiene que ser una acción clara (art. 4.11 del RGPD), y para los datos de salud, expreso |
