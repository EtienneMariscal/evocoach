import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { useDebouncedValue } from '@/core/hooks/use-debounced-value';
import { isWaitingForNetwork } from '@/core/query';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, ListItem, Screen, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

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

type RowProps = {
  exercise: Exercise;
  /** Abre la edición. Solo se pasa en los ejercicios propios: los del catálogo no se editan. */
  onEdit?: (exercise: Exercise) => void;
};

function Row({ exercise, onEdit }: RowProps) {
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
      onPress={
        onEdit === undefined
          ? undefined
          : () => {
              onEdit(exercise);
            }
      }
      // Pulsable, la fila se lee entera como un botón: sin esto se perdería la etiqueta «Propio».
      accessibilityLabel={
        onEdit === undefined
          ? undefined
          : t('library:exercises.row.ownLabel', { title: exercise.name, details: details ?? '' })
      }
      accessibilityHint={onEdit === undefined ? undefined : t('library:exercises.editHint')}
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
  /** El selector de sección de la Biblioteca; sin él, la pantalla enseña su propio título. */
  switcher?: ReactNode;
};

/**
 * Los ejercicios del profesional (T4.5): el catálogo y los suyos, con búsqueda por nombre o grupo muscular sin tildes ni
 * mayúsculas (RPC `search_exercises`, migración 016) y retraso de 250 ms tras la última tecla. Mismo diseño que los alimentos:
 * «Nuevo ejercicio» crea uno propio y tocar un ejercicio propio lo edita; los del catálogo no se editan.
 */
export function ExercisesScreen({ switcher }: Props) {
  const { t } = useTranslation(['library', 'errors']);
  const theme = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { showError } = useToast();
  const [text, setText] = useState('');
  const debounced = useDebouncedValue(text, EXERCISE_SEARCH_DEBOUNCE_MS);
  const search = useExerciseSearch(debounced);
  const { refetch } = search;
  const exercises = search.data;

  // Un refresco que falla con la lista ya cargada deja la lista (obsoleta) y avisa, una vez por fallo.
  const refreshError = search.isError && exercises !== undefined ? search.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);

  const searching =
    exercises !== undefined &&
    (search.isPlaceholderData ||
      normalizeExerciseQuery(text) !== normalizeExerciseQuery(debounced));

  const failure: AppErrorCode | null =
    exercises !== undefined
      ? null
      : search.isError
        ? mapSupabaseError(search.error).code
        : isWaitingForNetwork(search)
          ? 'network'
          : null;

  const header = (
    <View style={styles.header}>
      {switcher ?? <Text variant="heading">{t('library:exercises.title')}</Text>}
      <Button
        label={t('library:exercises.new')}
        onPress={() => {
          router.push('/professional/exercise/new');
        }}
        fullWidth
      />
      <Input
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
    failure !== null ? (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={t('library:exercises.retry')}
          onPress={() => {
            void search.refetch();
          }}
        />
      </Box>
    ) : exercises === undefined ? (
      <Box row align="center" gap={3}>
        <ActivityIndicator color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('library:exercises.loading')}
        </Text>
      </Box>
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
        renderItem={({ item }) => (
          <Row
            exercise={item}
            onEdit={
              item.isOwn
                ? (exercise) => {
                    router.push(`/professional/exercise/${exercise.id}`);
                  }
                : undefined
            }
          />
        )}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={search.isRefetching && !search.isPlaceholderData}
        onRefresh={() => {
          void search.refetch();
        }}
      />
    </Screen>
  );
}
