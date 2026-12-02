import type { APIRoute } from 'astro';
import { ALLOW_INDEXING } from '../lib/site';

/** `robots.txt` estático: cierra el sitio a los buscadores mientras no esté activada la indexación. */
export const GET: APIRoute = () =>
  new Response(ALLOW_INDEXING ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
