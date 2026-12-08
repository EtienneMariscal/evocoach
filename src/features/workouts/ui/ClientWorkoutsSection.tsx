import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Button, Card, ListItem, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { durationSeconds } from '../domain/finish';
import {
  CLIENT_HISTORY_PAGE,
  mayHaveOlderWorkouts,
  pageOfWorkouts,
  sortWorkoutHistory,
  WORKOUT_HISTORY_LIMIT,
  type WorkoutHistoryEntry,
} from '../domain/history';
import {
  useClientWorkoutHistory,
  useRefreshClientWorkoutsOnFocus,
} from '../hooks/use-client-workouts';
import { useDurationText } from './duration-text';

const useStyles = createStyles((theme) => ({
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

/**
 * Un entreno terminado: el día en que fue, cuánto duró y cuántas series hizo. No dice qué día de la rutina era: ese nombre sale del
 * plan del cliente, al que el entreno no está unido por clave (ADR 0057). Solo informativa (el resumen del entreno es del cliente).
 */
function ClientWorkoutRow({ entry }: { entry: WorkoutHistoryEntry }) {
  const { t } = useTranslation(['workouts']);
  const durationText = useDurationText();
  const seconds = durationSeconds(entry.startedAt, entry.finishedAt);
  const sets = t('workouts:history.sets', { count: entry.setCount });
  return (
    <ListItem
      testID={`client-workout-row-${entry.id}`}
      title={formatLocalDay(entry.localDate)}
      subtitle={
        seconds === null
          ? sets
          : t('workouts:clientHistory.detail', { duration: durationText(seconds), sets })
      }
    />
  );
}

/** Los entrenos ya leídos: cuántos hay, los más recientes y «Ver más»; o que aún no ha terminado ninguno. */
function ClientWorkoutsContent({ entries }: { entries: readonly WorkoutHistoryEntry[] }) {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const [shown, setShown] = useState(CLIENT_HISTORY_PAGE);
  const sorted = useMemo(() => sortWorkoutHistory(entries), [entries]);
  const { visible, hasMore } = pageOfWorkouts(sorted, shown);

  if (sorted.length === 0) {
    return (
      <Text tone="secondary" testID="client-workouts-empty">
        {t('workouts:clientHistory.empty')}
      </Text>
    );
  }
  return (
    <>
      <Text tone="secondary" testID="client-workouts-count">
        {mayHaveOlderWorkouts(sorted)
          ? t('workouts:history.limit', { count: WORKOUT_HISTORY_LIMIT })
          : t('workouts:history.count', { count: sorted.length })}
      </Text>
      {visible.map((entry, index) => (
        <View key={entry.id}>
          {index === 0 ? null : <View style={styles.separator} />}
          <ClientWorkoutRow entry={entry} />
        </View>
      ))}
      {hasMore ? (
        <Button
          testID="client-workouts-more"
          variant="secondary"
          label={t('workouts:clientHistory.more')}
          onPress={() => {
            setShown((count) => count + CLIENT_HISTORY_PAGE);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Los entrenos de un cliente en su ficha (T5.10, ADR 0057), SOLO LECTURA: los entrenos terminados del más reciente al más antiguo,
 * de diez en diez («Ver más»), con su duración y sus series. Lee de `useClientWorkoutHistory` (la RLS solo deja leerlos con vínculo
 * activo) y se relee al recuperar el foco la ficha. Sin lectura enseña la carga o el fallo con «Reintentar» (nunca «cargando» sin
 * red); con ella ya leída, un refresco que falla deja lo leído (obsoleto) y avisa con un aviso de texto.
 */
export function ClientWorkoutsSection({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['workouts']);
  const query = useClientWorkoutHistory(clientId);
  useRefreshClientWorkoutsOnFocus(clientId);
  useRefreshErrorToast(query);

  return (
    <Card density="pro" testID="client-workouts">
      <Text variant="heading">{t('workouts:clientHistory.title')}</Text>
      {query.data === undefined ? (
        <QueryStatus
          query={query}
          loadingMessage={t('workouts:clientHistory.loading')}
          retryLabel={t('workouts:retry')}
        />
      ) : (
        <ClientWorkoutsContent entries={query.data} />
      )}
    </Card>
  );
}
