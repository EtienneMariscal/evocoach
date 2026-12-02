import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { useFonts } from 'expo-font';

import { fontFace, type FontFace } from './tokens';

/**
 * Los ficheros de cada cara de `tokens.ts` (`fontFace`). Se importa cada peso por su ruta, no el índice del paquete: el índice
 * trae TODOS los pesos y estilos (≈ 8 MB de Inter) y Metro los metería en el paquete de la app. El tipo exige una entrada por
 * cada cara, así que una cara nueva sin fichero no compila.
 *
 * Se cargan EN TIEMPO DE EJECUCIÓN (`expo-font`), no con el plugin de configuración: así no cambia la huella nativa y no
 * hace falta un build nuevo del cliente de desarrollo (cuota de EAS, ADR 0013). Inter y Space Grotesk son OFL 1.1.
 */
export const FONT_SOURCES: Record<FontFace, number> = {
  [fontFace.displaySemiBold]: SpaceGrotesk_600SemiBold,
  [fontFace.displayBold]: SpaceGrotesk_700Bold,
  [fontFace.textRegular]: Inter_400Regular,
  [fontFace.textMedium]: Inter_500Medium,
  [fontFace.textSemiBold]: Inter_600SemiBold,
};

/**
 * Carga las fuentes de la app. `ready` es `true` cuando se puede seguir: cargadas O fallidas. Si fallan, la app arranca con la
 * fuente del sistema (sin los pesos del diseño) en lugar de quedarse en la pantalla de carga: una fuente no es motivo para
 * bloquear a quien viene a registrar su entreno. `error` lo recoge quien monta el hook para registrarlo.
 */
export function useAppFonts(): { ready: boolean; error: Error | null } {
  const [loaded, error] = useFonts(FONT_SOURCES);
  return { ready: loaded || error !== null, error };
}
