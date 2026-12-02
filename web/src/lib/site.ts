/** Datos del sitio que comparten el diseño base y las páginas. */
export const SITE_NAME = 'evocoach';

/**
 * Indexación DESACTIVADA por defecto: una vista previa o un despliegue sin dominio no debe aparecer en buscadores.
 * Solo se activa al publicar en el dominio definitivo, con `PUBLIC_ALLOW_INDEXING=true` en el build (ADR 0019, TW.5).
 */
export const ALLOW_INDEXING = import.meta.env.PUBLIC_ALLOW_INDEXING === 'true';
