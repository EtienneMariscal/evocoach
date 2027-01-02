# evocoach · web

Landing estática con [Astro](https://astro.build) (ADR 0019). Es independiente de la app: tiene su propio `package.json` y
lockfile (sin workspaces), `tsc`, ESLint, Jest, Metro y Prettier de la raíz no la ven, y no importa nada de `src/` ni de
`shared/` (lo comprueba `npm run deps`, regla `web-isolated`).

```powershell
npm --prefix web ci            # instalar
npm --prefix web run dev       # http://localhost:4321
npm --prefix web run check     # formato + contraste + astro check + build (lo mismo que hace el CI)
npm --prefix web run contrast  # solo el contraste de los colores
```

## Identidad visual y contenido

- **Colores y tipografía**: `src/styles/tokens.css` copia los tokens v0.1 del proyecto de Claude Design (mismos nombres
  `--ec-*`). Modo oscuro por defecto; el claro se activa con `prefers-color-scheme: light` (sin selector manual). Las fuentes
  (Space Grotesk e Inter) van autoalojadas con `@fontsource-variable`: nada se pide a terceros.
- **Contraste**: `scripts/check-contrast.mjs` calcula las ratios WCAG de las parejas de colores que usa la web en las dos paletas
  y falla por debajo de AA. Si usas una pareja nueva, añádela a `PAIRS`.
- **Textos**: todos están en `src/content/landing.ts`. Solo prometen lo que contempla el MVP del plan (Android primero; sin chat,
  cobros, PDF ni wearables), sin afirmaciones de salud ni de resultados, dicen «UE» y no una ciudad, y lo que aún no existe va en
  futuro. El contacto está solo en las páginas legales, cuando se publiquen.
- **Iconos**: trazados de Lucide (licencia ISC) en `src/lib/icons.ts`. El `favicon.svg` es provisional: aún no hay logotipo.
- Sin cookies ni scripts de terceros; así no hace falta banner. Si se añade analítica, tiene que ser sin cookies y declararse.

## Páginas legales

`/privacidad`, `/terminos`, `/eliminar-cuenta` y `/soporte` salen de `src/legal/*.md` (T9.1, T9.8). **Están ocultas en el dominio** hasta que el abogado revise los textos: en local y en las vistas previas de Vercel se ven con el aviso «Borrador». Cuándo y
cómo se publican: `docs/legal/t9-1-politica-notas.md`.

- El nombre, el NIF, la dirección y el correo del titular llegan por variables del hosting, nunca por el repositorio.
- `npm --prefix web run legal` comprueba que un borrador no llega al dominio y que no se publica nada a medias. Va dentro de `check`.
- Si cambia qué guarda la app, quién lo recibe o cuánto dura, cambia también `privacidad.md`. Si cambia qué puede hacer cada uno, cuánto cuesta o cómo se cierra una cuenta, `terminos.md`.

## Variables

Ver `.env.example`. Por defecto el sitio **no se indexa** (`noindex` y `robots.txt` cerrado): `PUBLIC_ALLOW_INDEXING=true`
solo se pone en el despliegue del dominio definitivo. Los datos personales del titular nunca van en el repositorio.
