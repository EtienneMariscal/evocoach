import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';
import { Card, ListItem, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { durationSeconds } from '../domain/finish';
import {
  mayHaveOlderWorkouts,
  sortWorkoutHistory,
  WORKOUT_HISTORY_LIMIT,
  type WorkoutHistoryEntry,
} from '../domain/history';
import { findWorkoutDay, type WorkoutPlan } from '../domain/routine';
import { useActiveRoutine } from '../hooks/use-active-routine';
import { useRefreshWorkoutHistoryOnFocus, useWorkoutHistory } from '../hooks/use-workout-history';
import { useDayTitle } from './day-title';
import { useDurationText } from './duration-text';
import { RoutineStatus } from './RoutineStatus';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.client.margin },
  header: { gap: theme.density.client.cardGap, paddingBottom: theme.density.client.cardGap },
  status: { padding: theme.density.client.margin },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

type RowProps = {
  readonly entry: WorkoutHistoryEntry;
  /**
   * La rutina vigente: `undefined` mientras no se sabe (cargando o fallida), `null` si no tiene ninguna. Con ella se le pone su nombre
   * al día del entreno y se decide si se puede abrir su resumen (que se pinta con los ejercicios del día de la rutina vigente).
   */
  readonly plan: WorkoutPlan | null | undefined;
};

/**
 * Un entreno terminado: el día de la rutina, cuándo fue, cuánto duró y cuántas series hizo. Si el día ya no está en la rutina
 * vigente (el profesional publicó otra) no hay con qué pintar su resumen: la fila lo dice y no se abre. Mientras la rutina no está
 * leída se deja abrir (la pantalla del entreno enseña entonces su propio estado).
 */
function HistoryRow({ entry, plan }: RowProps) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const dayTitle = useDayTitle();
  const durationText = useDurationText();

  const found = plan === undefined || plan === null ? null : findWorkoutDay(plan, entry.planDayId);
  const gone = plan !== undefined && found === null;
  let title = t('workouts:history.untitled');
  if (found !== null) {
    title = dayTitle(found.day, found.number);
  } else if (gone) {
    title = t('workouts:history.gone');
  }

  const seconds = durationSeconds(entry.startedAt, entry.finishedAt);
  const date = formatLocalDay(entry.localDate);
  const sets = t('workouts:history.sets', { count: entry.setCount });
  const subtitle =
    seconds === null
      ? t('workouts:history.detailNoDuration', { date, sets })
      : t('workouts:history.detail', { date, duration: durationText(seconds), sets });

  return (
    <ListItem
      testID={`workout-history-row-${entry.id}`}
      title={title}
      subtitle={subtitle}
      accessibilityHint={t('workouts:history.openHint')}
      onPress={
        gone
          ? undefined
          : () => {
              router.push(`/client/workout/session/${entry.id}`);
            }
      }
    />
  );
}

/**
 * La sección «Entrenos» de Progreso (T5.8, ADR 0055): los entrenos terminados del cliente, del más reciente al más antiguo, y cada
 * uno abre su resumen. Es una `FlashList` (hasta `WORKOUT_HISTORY_LIMIT` filas). Sin historial leído enseña la carga o el fallo con
 * «Reintentar» (nunca «cargando» sin red); con el historial ya leído, un refresco que falla deja la lista (obsoleta) y avisa con un
 * aviso de texto. Se relee al recuperar el foco y cuando la cola de envío se vacía (`SyncHost`), no al terminar un entreno.
 */
export function WorkoutHistoryPanel() {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const query = useWorkoutHistory();
  const routine = useActiveRoutine();
  const { showError } = useToast();
  const { refetch } = query;
  useRefreshWorkoutHistoryOnFocus();

  const refreshError = query.isError && query.data !== undefined ? query.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);

  const sorted = useMemo(
    () => (query.data === undefined ? [] : sortWorkoutHistory(query.data)),
    [query.data],
  );

  if (query.data === undefined) {
    return (
      <View style={styles.status}>
        <RoutineStatus query={query} loadingMessage={t('workouts:history.loading')} />
      </View>
    );
  }

  const header =
    sorted.length === 0 ? (
      <Card testID="workout-history-empty">
        <Text variant="heading">{t('workouts:history.empty.title')}</Text>
        <Text tone="secondary">{t('workouts:history.empty.description')}</Text>
      </Card>
    ) : (
      <View style={styles.header}>
        <Text tone="secondary" testID="workout-history-count">
          {mayHaveOlderWorkouts(sorted)
            ? t('workouts:history.limit', { count: WORKOUT_HISTORY_LIMIT })
            : t('workouts:history.count', { count: sorted.length })}
        </Text>
      </View>
    );

  return (
    <FlashList
      testID="workout-history-list"
      data={sorted}
      keyExtractor={(entry) => entry.id}
      renderItem={({ item }) => <HistoryRow entry={item} plan={routine.data} />}
      extraData={routine.data}
      ItemSeparatorComponent={Separator}
      ListHeaderComponent={header}
      contentContainerStyle={styles.list}
      refreshing={query.isRefetching}
      onRefresh={() => {
        void refetch();
      }}
    />
  );
}
