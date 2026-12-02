# 0019 · La web en dos piezas: landing ahora, panel de profesionales después

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: TW.1 (landing: TW.2–TW.6; panel: fase 2 del plan)

## Contexto

Se quiere una web con una landing de captación y, aparte, una versión de escritorio de lo que la app ofrece al
profesional (rol PROFESIONAL) para trabajar en pantalla grande. El cliente (rol CLIENTE) sigue solo en el móvil.

Lo que se sabe del repo (leído el 2026-12-02):

- El plan (§3.7) trata el panel web como fase 2, fuera del MVP, y deja `domain/` y `shared/contracts/` sin React Native
  (reglas `domain-is-pure` y `contracts-are-pure` de `npm run deps`).
- La app no compila hoy para web: `app.json` no tiene bloque `web` y no están instalados `react-native-web` ni
  `@expo/metro-runtime`.
- `src/core/supabase/secure-session-storage.ts` usa `expo-secure-store`, que no tiene implementación web.
- La base de datos no da ningún permiso a `anon` (guarda estructural 099): nada público puede insertar directamente.
- El acceso es por código de correo (ADR 0015): un login web no necesita URLs de redirección.
- `tsconfig.json`, ESLint, Jest y dependency-cruiser recorren todo el repo y no hay `metro.config.js`.
- El repositorio es público.

Las dos piezas tienen riesgos distintos. La landing es contenido público sin datos de salud y no toca la app. El panel
maneja datos de salud (RGPD art. 9), comparte código con la app y su mejor arquitectura depende de cómo salga el
constructor de planes (M4).

Suposiciones: el dominio será `evocoach.es` (T0.1 sigue abierto: registro, marca y `applicationId`) y las estimaciones de
horas del plan de trabajo son mías, sin verificar.

## Decisión

1. **Landing ahora.** Sitio estático con Astro en `web/`, en este mismo repositorio pero aislado de la app: su propio
   `package.json` y lockfile (sin workspaces), fuera de `tsc`, ESLint, Jest, dependency-cruiser y Metro, y sin importar
   nada de `src/`. Se despliega como estático en `evocoach.es`. No recoge datos personales ni usa cookies ni scripts de
   terceros; los datos del titular (domicilio, NIF) van en variables del hosting, nunca en el repositorio.
2. **Panel web de profesionales después del MVP móvil.** Se decidirá con un spike de un día cuando estén hechos M4
   (constructor) y M8 (panel y push), entre Expo Router web en este repo y una app aparte con monorepo. La decisión se
   registrará en un ADR nuevo. Criterios: si el constructor es usable en escritorio sin reescribirlo, cuánto código
   nativo queda sin adaptador y el coste de mantener una segunda interfaz. El SEO no cuenta: el panel va tras el login.
3. **Hábito barato mientras tanto.** El código nuevo de módulos solo nativos (cámara o galería, notificaciones, SQLite,
   SecureStore) va en `core/` detrás de un adaptador, con ficheros `.native.ts` y `.web.ts` (o `Platform`) desde el primer
   día. `domain/`, `hooks/` y `data/` no los importan directamente. Se cumple por convención y revisión; no se añade una
   regla de dependency-cruiser hasta que el panel justifique el coste.

## Alternativas descartadas

| Opción                                                   | Por qué no                                                                                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Landing con Expo Router estático                         | Peor rendimiento y SEO para una página de marketing, y menos libertad de diseño.                                                 |
| Landing con Next.js (export estático)                    | Más peso y superficie sin necesidad hoy. Solo compensaría con precios y pago en la misma web (fase 2), y se puede migrar luego. |
| Landing en un repositorio aparte                         | Los textos legales y `POLICY_VERSION` viven aquí: un solo PR cambiaría ambos. El precio es aislar `web/`.                        |
| Monorepo con workspaces desde ya                         | El ADR 0007 lo aplazó a propósito; añade herramientas sin beneficio inmediato.                                                   |
| Añadir `react-native-web` y decidir el panel ahora       | Suma dependencias y CI a una app que aún no tiene sus pantallas principales; el spike dará mejor información tras M4.            |
| Lista de espera insertando desde el navegador con `anon` | Imposible por diseño (guarda 099). Haría falta una Edge Function o un servicio externo (TW.6).                                   |

## Consecuencias

- Se gana: una landing sin riesgo para el MVP, una URL pública para política y borrado de cuenta que exige Google Play
  (parte web de T9.8) y un canal para reclutar los testers de la prueba cerrada (T10.9).
- Se paga: una segunda cadena de herramientas (Node y Astro), un job de CI con filtro de rutas y la identidad visual
  definida en la landing antes que en la app, que habrá que portar a `src/ui/theme/themes.ts` con su prueba de contraste.
- Reglas de contenido de la landing: solo lo que existe (Android primero; sin chat, cobros, PDF ni wearables; beta
  gratuita), sin afirmaciones de salud ni de resultados, "UE" y no "Frankfurt" (la región de staging difiere de la del
  ADR 0004 y está por unificar) y textos legales PROVISIONALES hasta T9.1 y T0.14.
- Se revierte borrando `web/` y su job de CI; la app no depende de ellos.
- No verificado: que `evocoach.es` esté registrado, la marca (OEPM/EUIPO), la viabilidad de Expo web con esta app y las
  horas de cada paso.
