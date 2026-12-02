# 0022 · Región de Supabase: Irlanda (eu-west-1) en staging y producción

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T0.3 (sustituye la parte de región del ADR 0004; el resto del 0004 sigue vigente)

## Contexto

El ADR 0004 fijó la región `eu-central-1` (Fráncfort) para los proyectos de Supabase. El proyecto de staging
(`staging-evocoach`, ref `vtbipsfdjitjyzszxhyx`) se creó en la región **`eu-west-1` (Irlanda)**, y desde el 2026-12-01 tiene
aplicadas las migraciones del repositorio. El proyecto de producción no existe todavía, así que la región se puede elegir
sin migrar datos.

Lo que importa para los datos de salud (RGPD art. 9) es que la base de datos, sus copias de seguridad y el almacenamiento
estén dentro de la UE: las dos regiones lo cumplen. El DPA de Supabase fija la región elegida al crear el proyecto para la
base de datos principal y sus copias (sección 6.1, ver `docs/legal/README.md`).

## Decisión

1. **Staging y producción en Irlanda (`eu-west-1`)**. No se recrea staging.
2. Producción se crea en `eu-west-1` desde el principio: staging y producción en la misma región evitan diferencias de
   latencia y de comportamiento entre entornos.
3. Sentry y PostHog siguen en la UE (Fráncfort, ADR 0021): son proveedores distintos con su propia región y no dependen
   de esta decisión.
4. Se actualiza la tabla de subencargados de `docs/legal/README.md` y la política de privacidad (T9.1) nombrará Irlanda.

## Alternativas descartadas

| Opción                          | Por qué no                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Recrear staging en Fráncfort    | Obliga a rehacer staging, reaplicar las migraciones y repetir la configuración de Auth, sin ganancia en protección de datos. |
| Producción en Fráncfort         | Dos regiones distintas entre entornos; cualquier diferencia de latencia o de límites aparecería solo en producción. |

## Consecuencias

- El ADR 0004 queda «Aceptada» con la región sustituida por este ADR; el plan (`docs/plan/evocoach-plan-v1.md`) sigue
  diciendo Fráncfort en varios sitios y se lee con esta corrección.
- La región no se puede cambiar después de crear el proyecto (habría que crear otro y migrar): conviene crear el de
  producción con esta decisión ya tomada.
- Producción se aplaza hasta antes de T10.8 (decisión del 2026-12-02): la organización actual es Free, con los dos
  proyectos activos que permite el plan (`CoachFlow` y `staging-evocoach`), y un proyecto de datos reales necesita un plan
  de pago (los proyectos Free se pausan a los 7 días con poca actividad, y no se pueden mezclar planes en una
  organización). Se creará una organización nueva solo para evocoach, en Pro, y en ella el proyecto en `eu-west-1`.
- Mientras tanto `staging-evocoach` se pausa si no tiene actividad; se reanuda desde el panel durante 90 días.
- Pendiente de la persona (T0.3): guardar la copia del DPA de Supabase y rellenar la tabla de evidencia de
  `docs/legal/README.md`.
