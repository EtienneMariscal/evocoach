# Documentación legal

> **Este repositorio es público.** Aquí solo va lo que puede ser público: documentos de terceros que ya lo son, los
> textos de la propia app y las listas de decisiones. **Nunca** se commitea: DNI/NIE/NIF, dirección personal, IBAN,
> contratos firmados con datos personales, correos con la gestoría ni capturas de paneles con claves. Eso se guarda
> fuera del repo (carpeta privada del usuario) y aquí solo se anota la fecha y dónde está.
>
> Nada de esta carpeta sustituye asesoría jurídica (plan §7).

## Índice

| Documento                                                    | Tarea       | Estado    |
| ------------------------------------------------------------ | ----------- | --------- |
| Evidencia de aceptación del DPA de Supabase (esta página)    | T0.3        | Pendiente |
| Subencargados (esta página)                                  | T0.3 · T9.1 | Borrador  |
| [Agenda y notas de la consulta con gestoría/abogado](t0-14-consulta-gestoria.md) | T0.14 | Borrador |
| [Fuentes de datos de terceros (alimentos, ejercicios)](data-sources.md) | T4.4 · T4.5 | Borrador |
| [Política de privacidad](../../web/src/legal/privacidad.md) y [qué revisar en ella](t9-1-politica-notas.md) | T9.1 · T9.8 | Borrador |
| [Términos de uso](../../web/src/legal/terminos.md) y [qué revisar en ellos](t9-1-terminos-notas.md) | T9.1 | Borrador |
| Registro de actividades (RAT, art. 30), EIPD (art. 35)       | T0.14 · T9.1 | Pendiente |
| Plantilla de DPA entre evocoach y cada profesional           | T0.14 · T9.1 | Pendiente |

## DPA con Supabase (T0.3)

El plan decía «firmar el DPA». Leída la página vigente (<https://supabase.com/legal/dpa>, 2026-12-01), **no hay un
paso de firma aparte**:

- El DPA «forma parte» de los Términos de Servicio de Supabase y se acepta con ellos y con el uso del servicio
  (secciones 12.2 y 15).
- Las Cláusulas Contractuales Tipo (Decisión (UE) 2021/914) se aplican por esa misma aceptación (12.2): módulo dos
  (responsable → encargado) o módulo tres (encargado → subencargado), este último el que corresponde si evocoach actúa
  como encargado del profesional (plan §7.1). Ley y tribunales de Irlanda.
- Región: la base de datos principal **y sus copias de seguridad** se guardan en la región elegida al crear el proyecto
  (6.1). Metadatos del proyecto, logs, telemetría y soporte pueden tratarse en otros lugares.
- Copias de seguridad y logs: hasta 365 días desde el borrado; el resto de datos, 30 días (11.2). Hay que declararlo en
  la política de privacidad.
- Cambios de subencargados: con suscripción a los avisos, 30 días de preaviso y 5 días para objetar (6.3).

Lo que se guarda como evidencia (la versión guardada el 2026-12-02 mantiene la numeración de secciones citada arriba):

| Campo                                   | Valor                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| URL                                     | <https://supabase.com/legal/dpa>                                                |
| Versión o fecha que muestre la página   | «Version 2 — December 1, 2026» (consultada el 2026-12-02)                       |
| Copia guardada (imprimir a PDF)         | [`supabase-dpa-2026-12-02.pdf`](supabase-dpa-2026-12-02.pdf)                    |
| Organización de Supabase que lo acepta  | Organización personal en plan Free (2026-12-02); su nombre lleva datos personales y no se anota aquí. Producción irá en una organización nueva en Pro (ADR 0022) |
| Suscrito a avisos de subencargados      | Sí, suscrito el 2026-12-02 (formulario en <https://supabase.com/legal/subprocessors>) |
| Lista de subencargados consultada       | «Subprocessor List», actualizada el 2026-10-12 (`October-12-2026.pdf`); consultada el 2026-12-02. Pendiente guardar copia y revisar los países de cada subencargado (T9.1) |

Si se quisiera una copia contrafirmada, habría que pedirla al soporte de Supabase: según el texto no hace falta.

## Subencargados previstos (plan §7.3)

| Proveedor               | Datos                                   | Región / garantía                         | Estado                                         |
| ----------------------- | --------------------------------------- | ----------------------------------------- | ---------------------------------------------- |
| Supabase                | Todos los datos de la app               | UE (Irlanda, eu-west-1: ADR 0022)         | DPA aceptado con los Términos; guardar copia   |
| Expo Push → FCM/APNs    | Token y notificación en tránsito        | EE. UU. (Expo, Google, Apple)             | Payload sin datos de salud (ADR 0010, pendiente) |
| Sentry                  | Errores sin datos personales            | UE (Frankfurt)                            | En uso (ADR 0021); falta aceptar el DPA        |
| PostHog                 | Eventos con consentimiento              | UE (Frankfurt)                            | No se usa: no está en la política              |
| Resend (correo)         | Correo electrónico y código de acceso   | EE. UU., cláusulas tipo (ADR 0015)        | En uso en staging                              |
| Vercel (web)            | IP de quien visita la web               | EE. UU.                                   | En uso; garantía por comprobar                 |
| EAS / GitHub            | Código y builds, sin datos de usuarios  | —                                         | —                                              |
| Expo (actualizaciones)  | IP e identificador aleatorio de la instalación, al abrir la app | EE. UU.            | ADR 0088; va en la política de privacidad (T9.1) |
