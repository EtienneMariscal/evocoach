# 0096 · Revisión de seguridad antes de la beta

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T10.5 («Revisión de seguridad (agente independiente), dependencias, límites», aceptación: «Hallazgos críticos = 0»). Migraciones 044, 045 y 046. Los topes por cuenta van
  en el ADR 0097. Corrige el punto 5 del ADR 0082 y cierra lo que los ADR 0027 y 0028 dejaron para esta tarea.

## Contexto

Un agente que no había escrito el código leyó las 43 migraciones, las cuatro Edge Functions, la sesión, los datos guardados en el móvil, los registros, los enlaces y el CI, con una pregunta: qué consigue
alguien que tiene una cuenta propia y llama a la API sin pasar por la app. Cada hallazgo se reprodujo después en la base local, y se añadió lo que el agente no miró: dependencias, manifiesto de Android,
asesor de seguridad de Supabase en staging y ajustes del repositorio.

**Resultado: ningún hallazgo crítico ni alto.** Cinco bajos y cinco informativos.

## Lo que se encontró y qué se hizo

| # | Hallazgo | Gravedad | Qué se hizo |
| --- | --- | --- | --- |
| 1 | El error al escribir el peso o una foto **de otra persona** decía si esa persona había retirado su permiso | Baja | Migración 044: solo se mira el permiso de quien escribe lo suyo |
| 2 | Llamando a la API se podía completar el alta de cliente y registrar el peso **sin que constara el consentimiento** | Baja | Migración 044: hace falta un sí expreso |
| 3 | Con una sesión robada se podía cambiar la contraseña sin saber la actual | Baja | `require_current_password` en local. En el proyecto alojado es un ajuste del panel |
| 4 | Sin topes de filas ni de archivos por cuenta | Baja | ADR 0097 |
| 5 | La acción que busca secretos en el CI estaba fijada por etiqueta, que su dueño puede mover | Baja | Fijada por el identificador del commit |
| 6 | Con una cuenta en pausa por baja, el profesional seguía archivando planes y contestando check-ins, y el job seguía pidiendo check-ins para un profesional que se va | Informativa | Migración 045 |
| 7 | El nombre y el del negocio admitían, escritos por la API, caracteres que cambian lo que se lee | Informativa | Migración 046 |
| 8 | La pantalla de accesos enseña los 100 últimos: abrir muchas veces una foto empuja fuera los anteriores | Informativa | Se acepta: siguen en la copia de los datos (T9.6), que los trae todos |
| 9 | Las actualizaciones sin build no van firmadas | Informativa | Se decide antes de publicar la primera (ADR 0088). Hoy no se ha publicado ninguna |
| 10 | Un intento que acaba en error no cuenta en los limitadores que van en la misma transacción | Informativa | Se acepta: los códigos de invitación, que es donde importa, ya se cuentan aparte (007) |

### El permiso lo exige la base

El ADR 0082 daba por bueno no haber contestado nunca, porque la app guarda la respuesta antes de terminar el alta. Era cierto en la app y no en la base. Es la base legal del tratamiento (art. 9.2.a del
RGPD), así que ahora la exige quien guarda los datos: para vincularse y para guardar peso, medidas y fotos, la última respuesta de `health_data` tiene que ser que sí. En staging no hay ningún cliente sin
respuesta, así que nadie pierde nada.

El permiso de las **fotos** no cambia: no haber contestado deja guardar y no deja verlas al profesional. Sigue siendo la decisión abierta de T0.14.

### Una cuenta en pausa

`archive_plan` y `review_checkin` responden `not_linked`, como al publicar, y el job no crea check-ins si el profesional está en pausa. Si cancela la baja, el siguiente sale el día que toque.

## Dependencias y compilación

- `npm audit` daba un aviso crítico: `cross-spawn`, que solo usan herramientas de desarrollo. Se actualiza (7.1.2) y quedan 0 críticos.
- Los altos que quedan no se alcanzan desde la app. Unos están en el lector de CSS que trae `react-native-svg` y solo se usa al abrir un SVG de fuera (la app dibuja los suyos); el arreglo que propone
  npm es volver a una versión de hace años. Los otros son de `jsdom`, que solo corre en las pruebas; su arreglo arrastraba paquetes publicados ese mismo día, y una versión con horas de vida es más riesgo
  que el aviso. Se vuelve a mirar en la siguiente subida de Expo.
- La plantilla nativa de Expo declara siempre el permiso de «mostrar sobre otras aplicaciones», que solo usan las herramientas de desarrollo. Las compilaciones `staging` y `production` dejan de pedirlo.
- En la web hay 5 avisos (2 altos), todos de una herramienta que solo corre al compilar.

## Revisado y sin nada que corregir

Permisos por defecto y rol `anon`; RLS y permisos por columna; funciones `SECURITY DEFINER`; sincronización e instantánea; invitaciones; políticas de Storage; jobs y retención; Edge Functions y su
secreto; sesión y datos cifrados en el móvil; registros y Sentry; avisos y enlaces; copia de seguridad de Android desactivada; secretos en el historial de git; actividades expuestas en el manifiesto (solo
la principal).

El asesor de Supabase avisa en staging de `rls_auto_enable`: la crea la plataforma y es la función de un disparador de eventos, así que Postgres no deja llamarla.

## Consecuencias y límites

- **Esto no es una auditoría externa ni una prueba de intrusión**: es la revisión que pide el plan antes de la beta.
- Falta lo que solo se cambia en los paneles, con permiso de quien los administra: pedir la contraseña actual y comprobar contraseñas filtradas (Supabase Auth), y los avisos de dependencias y los checks
  obligatorios (GitHub).
- `record_consent` acepta cualquier versión del texto con forma de versión. Se atará a las publicadas cuando existan los textos definitivos (T9.1).
- `assign_checkin_template` sigue sin mirar la pausa: guarda un ajuste que en pausa no crea nada.

## Alternativas consideradas

| Alternativa | Por qué no |
| --- | --- |
| Quitar los triggers del permiso y comprobarlo en cada RPC | La tabla se escribe también directamente bajo RLS: habría una forma de saltárselo |
| Exigir el permiso en la política de RLS | El error sería el genérico y la app no podría decir por qué ni llevar a los permisos |
| Limpiar los caracteres de los nombres en vez de rechazarlos | Cambiaría sin avisar lo que alguien escribió. El alta ya los rechaza |
| Mirar la pausa dentro de cada política | `is_pro_of` ya lo hace para todo lo demás: basta con usarla |
