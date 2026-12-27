# 0094 · Que no quede nada al borrar una cuenta, comprobado

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T9.11 («Pruebas de borrado completo y de exportación», aceptación: «Ninguna fila/objeto residual»). Pruebas, un job de CI y la migración 043, que corrige lo que encontraron.
  Sin cambios en la app ni dependencias.

## Contexto

El borrado (ADR 0084) y la copia de los datos (ADR 0091) tenían pruebas de sus piezas, con dos huecos:

- La de borrado miraba las tablas de `public` y solo las columnas que llevan el id de alguien. No veía un nombre en un texto, un id dentro de un JSON ni los esquemas internos (`auth`, `private`,
  `storage`).
- Auth, Storage y las Edge Functions juntos solo se habían probado a mano.

## Decisión

**1. La base entera, antes y después (pgTAP, `055_account_leaves_nothing`).** Se resume el contenido de todas las tablas de todos los esquemas, se crean una profesional y su clienta con datos en cada
tabla, se borran y la base tiene que quedar **idéntica**. Mientras queda una de las dos, se busca a la otra en cualquier columna por su id, su correo o su nombre. Una tabla nueva entra sola: si nadie la
siembra en `support/pair_data.psql`, falla la primera prueba.

La copia se compara con la base del mismo modo: en qué tablas sale el id de la persona en más o menos filas de las que se lleva. Lo que falta está escrito en la prueba, con su motivo.

**2. El recorrido con los servicios de verdad (`npm run test:account`).** `scripts/check-account-lifecycle.mjs` da de alta a las dos en Auth, sube fotos a Storage, pide la copia y la abre, pide el borrado,
adelanta su plazo y llama a `delete-account`. Comprueba lo que la base no sabe: que no queda ningún archivo en el disco, que las URL firmadas dejan de abrir, que no se puede volver a entrar y que la
sesión que el móvil aún conserva no lee ni sube nada. Solo funciona contra el Supabase local.

**3. En el CI, en un job aparte (`account-check`).** El ADR 0081 descartó arrancar las funciones de verdad en el CI por los minutos que suma. Aquí compensa: es lo único que habría visto el fallo de
abajo, y al ir en paralelo con `db-check` apenas alarga la espera.

## Lo que encontró

Auth anota cada alta, entrada y borrado en `auth.audit_log_entries`, con el correo y el id de la persona. Esa tabla no cuelga del usuario, así que sobrevivía al borrado, y el propio borrado añadía otra
línea con su correo. Ninguna prueba en SQL podía verlo, porque esas líneas las escribe el servidor de Auth.

La migración 043 las añade al job de retención (ADR 0093): las de alguien sin cuenta caen en la siguiente pasada y las demás, a los 90 días, como los avisos. En un proyecto alojado, escribir ahí es
opcional; en staging la tabla está vacía. Queda cubierto si algún día se activa.

## Consecuencias y límites

- Entre el borrado y la siguiente pasada diaria (04:23 UTC) quedan esas líneas y los avisos que hablan de la persona en la cuenta de su profesional.
- Cuando se va un profesional, su id, ya sin nadie detrás, sigue en los check-ins que contestó su cliente (ADR 0084). Se va con la cuenta del cliente.
- Al profesional le queda su invitación gastada, sin decir de quién.
- Fuera de la base no llega nada de esto: las copias de seguridad y los registros que Supabase guarda en su plataforma (Auth, API) siguen sus propios plazos. Hay que decirlo en la política de privacidad
  (T9.1).
- `test:account` llama al job de retención de verdad en la base local, así que también borra lo caducado que hubiera en ella.

## Alternativas consideradas

| Alternativa                                                | Por qué no                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Una lista de tablas y columnas que revisar                 | Se queda atrás con la primera tabla nueva, que es justo cuando hace falta       |
| Borrar esas líneas desde `delete-account`                  | Auth escribe la última después de borrar al usuario; el job ya pasa cada día     |
| Desactivar el registro de Auth en el panel                 | Es un ajuste que nadie vigila, y las líneas ya escritas seguirían ahí            |
| Solo el script, sin el job del CI                          | Se dejaría de ejecutar; es lo que pasaba con los recorridos a mano              |
