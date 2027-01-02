import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { getSessionUser, useSessionUser } from '@/features/auth';

import { announcementsRepository } from '../data/announcements-repository';
import type { Announcement } from '../domain/announcement';

const keys = userQueryKeys('announcements');
const unreadKey = (userId: string) => keys.scoped(userId, 'unread');

/** Los avisos que la persona con sesión aún no ha marcado como leídos, el más antiguo primero. */
export function useUnreadAnnouncements() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: unreadKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => announcementsRepository.unread(),
  });
}

/** Marca uno como leído. Con otra sesión ya abierta («Reintentar» puede pulsarse después) no se manda: constaría que lo leyó otra persona. */
export function useMarkAnnouncementRead() {
  const owner = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (owner === undefined || getSessionUser()?.id !== owner) {
        throw new AppError('auth');
      }
      await announcementsRepository.markRead(id);
      return { owner, id };
    },
    onSuccess: ({ owner: reader, id }) => {
      queryClient.setQueryData<readonly Announcement[]>(unreadKey(reader), (unread) =>
        unread?.filter((announcement) => announcement.id !== id),
      );
      // Corta una lectura de antes que siguiera en marcha: lo volvería a enseñar.
      void queryClient.invalidateQueries({ queryKey: unreadKey(reader) });
    },
  });
}
