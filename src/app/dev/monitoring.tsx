import { Redirect } from 'expo-router';

import { MonitoringCheck } from '@/features/feedback';

/** Ruta interna de desarrollo: en un build de producción (`__DEV__` falso) no existe y se vuelve al inicio. */
export default function MonitoringRoute() {
  if (!__DEV__) {
    return <Redirect href="/" />;
  }
  return <MonitoringCheck />;
}
