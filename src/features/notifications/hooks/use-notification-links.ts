import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { clearNotificationTap, useNotificationTap } from '@/core/notifications';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { noticesRepository } from '../data/notices-repository';
import {
  knownDestination,
  noticeDestination,
  parseNotificationData,
  reminderDestination,
  type Destination,
  type LinkZone,
} from '../domain/notification-link';

/**
 * Abre la pantalla del aviso que se ha pulsado (T8.11, ADR 0080). Vive en el `_layout` de cada zona, así que solo actúa con la zona ya
 * abierta: si el aviso abrió la app, o no había sesión, la pulsación espera en el módulo nativo hasta ese momento.
 *
 * Cada pulsación se atiende una vez. Si el tipo del aviso basta para saber su pantalla se abre al momento, sin esperar a la red (ADR 0103). Si
 * no, lee antes su fila: si la lectura falla sale el texto de su código con
 * «Reintentar», y si el aviso no es de esta cuenta la persona se queda donde estaba. Otra pulsación, o cerrar la zona, deja sin efecto la
 * lectura en curso.
 */
export function useNotificationLinks(zone: LinkZone): void {
  const tap = useNotificationTap();
  const userId = useSessionUser()?.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showError } = useToast();
  // Cuál es la pulsación vigente. No se cancela en la limpieza del efecto de abajo: olvidar la pulsación ya lo vuelve a ejecutar.
  const current = useRef(0);

  useEffect(
    () => () => {
      current.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (tap === null || userId === undefined) {
      return;
    }
    clearNotificationTap();
    current.current += 1;
    const mine = current.current;

    const go = (destination: Destination | null) => {
      // Un recordatorio puede seguir en la barra del móvil cuando ya hay otra persona con sesión.
      if (destination?.zone !== zone) {
        return;
      }
      if ('tab' in destination) {
        // Las pestañas están siempre debajo: `navigate` apilaría una segunda copia de todas encima.
        router.dismissTo(destination.tab);
      } else {
        router.navigate(destination.screen);
      }
    };

    const refresh = () => {
      if (zone === 'client') {
        // El aviso dice que algo ha cambiado en el servidor: si su pantalla ya era la que se veía, sin esto seguiría enseñando lo de antes.
        // Al profesional no: releerlo todo volvería a pedir la foto que tuviera abierta y anotaría un acceso que no ha ocurrido (ADR 0062).
        void queryClient.invalidateQueries(
          { predicate: (query) => query.queryKey[1] === userId },
          { cancelRefetch: false },
        );
      }
    };

    const openNotice = async (id: string) => {
      try {
        const notice = await noticesRepository.read(userId, id);
        if (mine !== current.current || notice === null) {
          return;
        }
        refresh();
        go(noticeDestination(notice));
      } catch (error) {
        if (mine === current.current) {
          showError(error, {
            onRetry: () => {
              void openNotice(id);
            },
          });
        }
      }
    };

    const link = parseNotificationData(tap.data);
    if (link?.kind === 'reminder') {
      go(reminderDestination(link.reminder));
    } else if (link !== null) {
      const known = knownDestination(link.type);
      if (known === null) {
        void openNotice(link.id);
      } else {
        refresh();
        go(known);
      }
    }
  }, [tap, userId, zone, router, queryClient, showError]);
}
