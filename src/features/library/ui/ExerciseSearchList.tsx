import { FlashList } from '@shopify/flash-list';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useDebouncedValue } from '@/core/hooks/use-debounced-value';
import { QueryStatus, usePullToRefresh, useRefreshErrorToast } from '@/features/feedback';
import { Input, ListItem, Screen, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import {
  EXERCISE_SEARCH_DEBOUNCE_MS,
  mayHaveMoreExercises,
  normalizeExerciseQuery,
  type Exercise,
} from '../domain/exercise';
import { useExerciseSearch } from '../hooks/use-exercise-search';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  footer: { paddingTop: theme.density.pro.cardGap, gap: theme.space[2] },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

/** Lo que pasa al pulsar un ejercicio de la lista (editarlo, elegirlo) y cómo se lo dice al lector de pantalla. */
export type ExerciseRowAction = {
  readonly onPress: () => void;
  readonly hint: string;
};

function Row({ exercise, action }: { exercise: Exercise; action: ExerciseRowAction | undefined }) {
  const { t } = useTranslation(['library']);
  const details =
    exercise.muscleGroup !== null && exercise.equipment !== null
      ? t('library:exercises.row.details', {
          group: exercise.muscleGroup,
          equipment: exercise.equipment,
        })
      : (exercise.muscleGroup ?? exercise.equipment ?? undefined);
  return (
    <ListItem
      testID={`exercise-${exercise.id}`}
      title={exercise.name}
      subtitle={details}
      onPress={action?.onPress}
      // Pulsable, la fila se lee entera como un botón: sin esto se perdería la etiqueta «Propio».
      accessibilityLabel={
        action === undefined
          ? undefined
          : exercise.isOwn
            ? t('library:exercises.row.ownLabel', { title: exercise.name, details: details ?? '' })
            : t('library:exercises.row.label', { title: exercise.name, details: details ?? '' })
      }
      accessibilityHint={action?.hint}
      trailing={
        exercise.isOwn ? (
          <Text variant="label" tone="brand">
            {t('library:exercises.own')}
          </Text>
        ) : undefined
      }
    />
  );
}

type Props = {
  /** Lo de arriba del buscador: el título o el selector de sección, y los botones de la pantalla. */
  top: ReactNode;
  /** Qué hace cada ejercicio al pulsarlo. Sin acción (`undefined`), la fila solo informa. */
  rowAction?: (exercise: Exercise) => ExerciseRowAction | undefined;
};

/**
 * La lista de ejercicios con su buscador (T4.5), compartida por la Biblioteca y por el selector del constructor de rutinas
 * (T4.12): búsqueda por nombre o grupo muscular sin tildes ni mayúsculas (RPC `search_exercises`, migración 016) con retraso de
 * 250 ms tras la última tecla, en una `FlashList`. Sin texto lista los primeros por orden alfabético. Solo trae los primeros 50: si
 * llena el tope, un aviso pide afinar el texto.
 */
export function ExerciseSearchList({ top, rowAction }: Props) {
  const { t } = useTranslation(['library']);
  const styles = useStyles();
  const [text, setText] = useState('');
  const debounced = useDebouncedValue(text, EXERCISE_SEARCH_DEBOUNCE_MS);
  const search = useExerciseSearch(debounced);
  useRefreshErrorToast(search);
  const onRefresh = usePullToRefresh(search);
  const exercises = search.data;

  const searching =
    exercises !== undefined &&
    (search.isPlaceholderData ||
      normalizeExerciseQuery(text) !== normalizeExerciseQuery(debounced));

  const header = (
    <View style={styles.header}>
      {top}
      <Input
        testID="exercise-search"
        label={t('library:exercises.search.label')}
        helper={t('library:exercises.search.hint')}
        value={text}
        onChangeText={setText}
        inputMode="search"
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {exercises === undefined ? null : (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {searching
            ? t('library:exercises.searching')
            : t('library:exercises.count', { count: exercises.length })}
        </Text>
      )}
    </View>
  );

  const empty =
    exercises === undefined ? (
      <QueryStatus
        query={search}
        loadingMessage={t('library:exercises.loading')}
        retryLabel={t('library:exercises.retry')}
      />
    ) : searching ? null : (
      <Text tone="secondary">
        {normalizeExerciseQuery(debounced) === ''
          ? t('library:exercises.empty')
          : t('library:exercises.noMatch')}
      </Text>
    );

  const footer =
    exercises !== undefined && !searching && mayHaveMoreExercises(exercises) ? (
      <View style={styles.footer}>
        <Text tone="secondary">{t('library:exercises.more')}</Text>
      </View>
    ) : null;

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="exercises-list"
        data={exercises ?? []}
        keyExtractor={(exercise) => exercise.id}
        renderItem={({ item }) => <Row exercise={item} action={rowAction?.(item)} />}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={search.isRefetching && !search.isPlaceholderData}
        onRefresh={onRefresh}
      />
    </Screen>
  );
}
