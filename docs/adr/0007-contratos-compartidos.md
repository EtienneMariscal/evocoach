# 0007 · Contratos Zod compartidos entre la app y las Edge Functions

- **Estado**: Aceptada
- **Fecha**: 2026-11-29 (despliegue a staging verificado el mismo día)
- **Tarea relacionada**: T0.11

## Contexto

El plan (§6) pide un esquema Zod por contrato (`shared/contracts/`) que validen igual la app y las Edge Functions, para
que no diverjan. Las dos mitades corren en entornos distintos: la app en Expo/Metro/Jest (TypeScript con `tsc`) y las
funciones en Deno (el runtime de Supabase). La duda abierta era si el empaquetado de Edge Functions admite imports
fuera de `supabase/functions`; la documentación solo recomienda una carpeta `_shared` dentro de ella.

El spike usó un contrato de prueba (`ping`) y una función de prueba (`contracts-ping`), sin lógica de producto.

## Decisión

1. **Los contratos viven en `shared/contracts/`**, en la raíz del repo y fuera de `src/` y de `supabase/`. Un fichero
   por área, sin `index.ts` que los reexporte. Solo importan `zod` y otros ficheros de `shared/contracts`, con la
   extensión `.ts` en los imports relativos (lo exige Deno). `npm run deps` lo comprueba (regla `contracts-are-pure`,
   que ahora cruza también `shared/`).
2. **La app importa por el alias `@contracts/*`** (`tsconfig.json` y `jest.config.js`; Metro lo toma de `tsconfig.json`).
   **Las funciones importan por ruta relativa**: `../../../shared/contracts/ping.ts`.
3. **`zod` se resuelve distinto a cada lado.** En la app, desde `node_modules` (4.6.7 en el lockfile). En cada función,
   con un `deno.json` propio (`"zod": "npm:zod@4.6.7"`). Las dos versiones deben moverse a la vez.
4. **El código Deno queda fuera de `tsc`, ESLint y Jest** (globales e imports distintos): `supabase/functions` está en
   el `exclude` de `tsconfig.json` y en `globalIgnores` de ESLint, y `/supabase/` en `testPathIgnorePatterns` de Jest.
   Prettier sí lo formatea. Su lint, comprobación de tipos y tests (`deno lint`, `deno check`, `deno test`) se añadirán
   al job `db-check` (T1.17); hoy nada comprueba los tipos del código Deno. **Actualización (2026-12-14, ADR 0060):** `deno check` y
   `deno lint` ya corren en el CI, en un job aparte (`edge-check`, Deno 2.1.4) y sobre el `index.ts` de cada función; `deno test` llegó con T8.12 (ADR 0081).

## Verificado

Medido el 2026-11-29 con zod 4.6.7, TypeScript 6.0 y Supabase CLI 3.4.0:

| Comprobación                                                              | Resultado                                                         |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `npm run check` (formato, lint, `tsc`, `deps`, Jest)                      | Verde: 16 tests, 8 de ellos del contrato                          |
| Un import de `react-native` metido en `shared/contracts`                  | `deps` falla con `contracts-are-pure`                             |
| `npx expo export --platform android` con un import de `@contracts/ping`   | Empaqueta; el `.hbc` (3,1 MB) contiene el texto `localDate`      |
| `supabase functions serve` en local (edge-runtime 1.79.5, Deno 2.1.4)     | La función carga el esquema de `shared/` y valida (ver abajo)     |
| `supabase functions deploy` a staging, empaquetado con Docker (663 kB)    | Despliega; la función desplegada responde igual que en local      |
| `supabase functions deploy --use-api`, empaquetado en el servidor         | Sube `deno.json`, `index.ts` y los dos ficheros de `shared/contracts`; responde igual |

Respuestas de la función, en local y en staging (edge-runtime 1.79.1, Deno 2.1.4) con los dos tipos de despliegue:
petición válida 200 con el eco; fecha `2026-02-30`, mensaje vacío y cuerpo que no es JSON, 400 con
`{ error: { code: "validation", … } }`; `GET`, 405.

El despliegue de prueba se hizo el 2026-11-29 en `staging-evocoach` con `--no-verify-jwt` (la función solo valida y
devuelve el eco). Se borró al terminar: `functions list` quedó vacío y la URL responde 404.

## No verificado

- El despliegue desde CI (T10.8 y siguientes): se probó desde la máquina del desarrollador con CLI 3.4.0.
- El peso de `zod` en el bundle de la app, la comprobación de tipos del código Deno y iOS.

## Alternativas descartadas

| Opción                                                              | Por qué no                                                                                                  |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Contratos en `supabase/functions/_shared` e importarlos desde la app | La app importaría de una carpeta Deno con otro `tsconfig`; es la forma segura para Deno, pero ensucia la app |
| Copia generada de `shared/contracts` en `_shared` desde el principio | No hace falta: el despliegue acepta ficheros fuera de `supabase/functions`. Queda como plan B si un CLI futuro lo rompe |
| Paquete de monorepo (`packages/contracts`)                          | El plan lo deja para la fase 2; añade herramientas que hoy no hacen falta                                    |
| Duplicar los esquemas a mano en cada lado                           | La divergencia pasaría sin que nada falle: es justo lo que se quiere evitar                                  |
| `import { z } from 'npm:zod'` dentro de `shared/contracts`          | `tsc` y Metro no entienden el prefijo `npm:`                                                                |

## Consecuencias

- Cada contrato nuevo (T6.5, T7.3, T8.7…) sigue estas reglas y trae su test Jest junto al esquema.
- `contracts-ping` y el contrato `ping` son desechables: se borran cuando haya un contrato real (T7.3 o antes). El
  `localDateSchema` y el error `{ error: { code, message } }` de `common.ts` sí se quedan. **Hecho en T7.3 (ADR 0060)**: se borraron
  con el contrato `photo-access`, el primero real. Esa tarea también matiza el punto 4: la lógica de cada función (sin nada de Deno) y sus
  pruebas sí pasan por `tsc`, ESLint y Jest; solo el `index.ts` de cada función queda fuera.
- Subir `zod` exige tocar el `package.json` y el `deno.json` de cada función. Si hay más de una, valorar un
  `deno.json` común o una comprobación en CI.
