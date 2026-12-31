import { View, useWindowDimensions } from 'react-native';
import { Controller } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Box, CellButton, Icon, Input, Text } from '@/ui/primitives';
import { createStyles, useFontScale, useTheme } from '@/ui/theme';

import { formatReps } from '../domain/routine';
import { PreviousSet } from './PreviousSet';
import { useSetEditor, type SetRowProps } from './use-set-editor';

const useStyles = createStyles((theme) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[1],
    padding: theme.space[1],
    borderRadius: theme.radius.lg,
  },
  saved: { backgroundColor: theme.color.brand.tint },
  index: { width: theme.size.setTable.index, alignItems: 'center' },
  previous: { flex: 1 },
  weight: { width: theme.size.setTable.weight },
  reps: { width: theme.size.setTable.reps },
  rpe: { width: theme.size.setTable.rpe },
  doneColumn: { width: theme.size.touchTarget.min },
}));

/** Si la tabla cabe: con la letra grande o en una pantalla estrecha, cada serie va en su ficha (`SetRow`). */
export function useSetTableFits(): boolean {
  const { setTable } = useTheme().size;
  const { width } = useWindowDimensions();
  return useFontScale() <= setTable.maxFontScale && width >= setTable.minScreen;
}

/** Los nombres de las columnas. El lector de pantalla no los lee: cada campo ya dice el suyo. */
export function SetTableHeader() {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const columns = [
    ['index', styles.index, t('workouts:session.set.columns.set')],
    ['previous', styles.previous, t('workouts:session.set.columns.previous')],
    ['weight', styles.weight, t('workouts:session.set.columns.weight')],
    ['reps', styles.reps, t('workouts:session.set.columns.reps')],
    ['rpe', styles.rpe, t('workouts:session.set.columns.rpe')],
    ['done', styles.doneColumn, t('workouts:session.set.columns.done')],
  ] as const;
  return (
    <View
      style={styles.row}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {columns.map(([key, style, label]) => (
        <View key={key} style={style}>
          <Text
            variant="caption"
            tone="secondary"
            align={key === 'previous' ? undefined : 'center'}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Una serie en la tabla (ADR 0109): lo de la última vez, la carga, las repeticiones, el RPE y su casilla. La casilla guarda lo escrito, guarda los cambios si se ha
 * corregido y, si ya estaba guardada tal cual (o se ha dejado en blanco), pregunta si borrarla. Los errores van debajo, a todo el ancho.
 */
export function SetTableRow(props: SetRowProps) {
  const { exercise, setIndex, saved, previous } = props;
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const editor = useSetEditor(props);
  const isSaved = saved !== undefined && !editor.isDirty;
  const target = { number: setIndex, name: exercise.name };
  const label =
    saved === undefined
      ? t('workouts:session.set.saveFor', target)
      : editor.isDirty
        ? t('workouts:session.set.updateFor', target)
        : t('workouts:session.set.savedFor', target);

  const fields = [
    {
      name: 'weight',
      style: styles.weight,
      label: t('workouts:session.set.weight'),
      placeholder: undefined,
      inputMode: 'decimal',
      maxLength: 8,
    },
    {
      name: 'reps',
      style: styles.reps,
      label: t('workouts:session.set.reps'),
      placeholder: formatReps(exercise.repsMin, exercise.repsMax),
      inputMode: 'numeric',
      maxLength: 3,
    },
    {
      name: 'rpe',
      style: styles.rpe,
      label: t('workouts:session.set.rpe'),
      placeholder: undefined,
      inputMode: 'decimal',
      maxLength: 4,
    },
  ] as const;

  return (
    <Box testID={`set-row-${exercise.id}-${setIndex}`}>
      <View style={[styles.row, isSaved ? styles.saved : undefined]}>
        <View style={styles.index}>
          <Text variant="bodyStrong" numeric>
            {setIndex}
          </Text>
        </View>
        <View style={styles.previous}>
          {previous === null ? (
            <Text
              variant="caption"
              tone="secondary"
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              {t('workouts:session.set.previous.none')}
            </Text>
          ) : (
            <PreviousSet
              set={previous}
              setIndex={setIndex}
              exercise={exercise}
              compact
              disabled={saved !== undefined}
              onUse={editor.copy}
            />
          )}
        </View>
        {fields.map(({ name, style, label: fieldLabel, ...input }) => (
          <View key={name} style={style}>
            <Controller
              control={editor.control}
              name={name}
              render={({ field }) => (
                <Input
                  {...input}
                  cell
                  testID={`set-${name}-${exercise.id}-${setIndex}`}
                  label={editor.fieldName(fieldLabel)}
                  value={field.value}
                  onChangeText={field.onChange}
                  autoCorrect={false}
                  autoCapitalize="none"
                  error={editor.errorText(name)}
                />
              )}
            />
          </View>
        ))}
        <CellButton
          testID={`set-save-${exercise.id}-${setIndex}`}
          label={label}
          // Al guardarla cambia su nombre: el lector de pantalla lo dice.
          announce
          variant={isSaved ? 'filled' : 'outline'}
          loading={editor.isPending}
          onPress={() => {
            if (isSaved || (saved !== undefined && editor.isBlank())) {
              editor.confirmRemove();
            } else {
              editor.submit();
            }
          }}
        >
          <View testID={isSaved ? `set-saved-${exercise.id}-${setIndex}` : undefined}>
            <Icon name="check" tone={isSaved ? 'onBrand' : 'secondary'} />
          </View>
        </CellButton>
      </View>
      {fields.map(({ name }) => {
        const error = editor.errorText(name);
        return error === undefined ? null : (
          <Text
            key={name}
            variant="caption"
            tone="danger"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        );
      })}
    </Box>
  );
}
