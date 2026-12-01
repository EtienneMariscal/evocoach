import { Redirect } from 'expo-router';

import { Gallery } from '@/ui/gallery';

/** Ruta interna de desarrollo: en un build de producción (`__DEV__` falso) no existe y se vuelve al inicio. */
export default function GalleryRoute() {
  if (!__DEV__) {
    return <Redirect href="/" />;
  }
  return <Gallery />;
}
