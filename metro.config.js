// Metro (bundler de la app). Base: la configuración por defecto de Expo.
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// `web/` es la landing de Astro (ADR 0019): otro proyecto, con su propio `node_modules`, que no entra en el bundle de la
// app. Sin esto Metro la rastrearía entera al arrancar. El patrón se aplica a rutas relativas a la raíz del proyecto.
config.resolver.blockList = [].concat(config.resolver.blockList ?? [], /^web(?:[\\/].*)?$/);

module.exports = config;
