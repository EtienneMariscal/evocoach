// @ts-check
import { defineConfig } from 'astro/config';

// Sitio estático (ADR 0019). `SITE_URL` fija la URL pública en el despliegue (TW.5); sin ella se usa el dominio previsto.
export default defineConfig({
  site: process.env.SITE_URL ?? 'https://evocoach.es',
  output: 'static',
  vite: {
    // Fija el tsconfig de la web. Sin esto Vite busca uno aplicable subiendo por los directorios y, para los ficheros de
    // node_modules (que el `include` de web/tsconfig.json no cubre), acaba en el de la raíz de la app, que extiende
    // `expo/tsconfig.base`: no está instalado en el CI ni en el hosting de la web, que solo instalan `web/`.
    tsconfig: 'tsconfig.json',
  },
});
