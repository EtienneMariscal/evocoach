// Metro (bundler de la app). Base: la configuración por defecto de Expo con el serializador de Sentry, que da a cada bundle y
// a su sourcemap un Debug ID único: así Sentry traduce las trazas de un build de producción (Hermes) sin depender del nombre
// del release (T2.10, ADR 0021).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(__dirname);

// `web/` es la landing de Astro (ADR 0019): otro proyecto, con su propio `node_modules`, que no entra en el bundle de la
// app. Sin esto Metro la rastrearía entera al arrancar. El patrón se aplica a rutas relativas a la raíz del proyecto.
config.resolver.blockList = [].concat(config.resolver.blockList ?? [], /^web(?:[\\/].*)?$/);

module.exports = config;
