// @ts-check
import { defineConfig } from 'astro/config';

// Sitio estático (ADR 0019). `SITE_URL` fija la URL pública en el despliegue (TW.5); sin ella se usa el dominio previsto.
export default defineConfig({
  site: process.env.SITE_URL ?? 'https://evocoach.es',
  output: 'static',
});
