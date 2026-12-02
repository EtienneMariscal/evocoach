# evocoach · web

Landing estática con [Astro](https://astro.build) (ADR 0019). Es independiente de la app: tiene su propio `package.json` y
lockfile (sin workspaces), `tsc`, ESLint, Jest, Metro y Prettier de la raíz no la ven, y no importa nada de `src/` ni de
`shared/` (lo comprueba `npm run deps`, regla `web-isolated`).

```powershell
npm --prefix web ci            # instalar
npm --prefix web run dev       # http://localhost:4321
npm --prefix web run check     # formato + astro check + build (lo mismo que hace el CI)
```

## Variables

Ver `.env.example`. Por defecto el sitio **no se indexa** (`noindex` y `robots.txt` cerrado): `PUBLIC_ALLOW_INDEXING=true`
solo se pone en el despliegue del dominio definitivo. Los datos personales del titular nunca van en el repositorio.
