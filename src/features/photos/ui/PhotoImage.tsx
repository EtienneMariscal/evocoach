import { usePhotoUrl, useRefreshPhotoUrl } from '../hooks/use-photo-url';
import { PhotoFrame, type PhotoFrameProps } from './PhotoFrame';

type Props = Omit<PhotoFrameProps, 'result' | 'onRefresh'>;

/**
 * Una foto de progreso PROPIA (T7.4, ADR 0061): pide su URL firmada cuando aparece (`usePhotoUrl`, con la sesión del cliente) y la
 * pinta con `PhotoFrame`. La foto de un cliente vista por su profesional es otra cosa (`ClientPhotoViewerScreen`: `photo-access`).
 */
export function PhotoImage(props: Props) {
  const result = usePhotoUrl(props.photo);
  const refresh = useRefreshPhotoUrl(props.photo);
  return <PhotoFrame {...props} result={result} onRefresh={refresh} />;
}
