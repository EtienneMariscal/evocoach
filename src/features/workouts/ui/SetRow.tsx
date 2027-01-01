import { Controller } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Column, Input, Text } from '@/ui/primitives';

import { formatReps } from '../domain/routine';
import { PreviousSet } from './PreviousSet';
import { useSetEditor, type SetRowProps } from './use-set-editor';

/**
 * Una serie en su ficha, cuando la tabla no cabe (ADR 0109): los campos con su etiqueta, que saltan de línea, y sus botones con texto. Ya guardada, «Guardar» pasa a
 * «Actualizar» y aparece «Borrar». Dice «Guardada» en TEXTO cuando la serie está guardada en el dispositivo (la cola la envía al servidor).
 */
export function SetRow(props: SetRowProps) {
  const { exercise, setIndex, saved, previous } = props;
  const { t } = useTranslation(['workouts']);
  const editor = useSetEditor(props);

  return (
    <Box gap={2} testID={`set-row-${exercise.id}-${setIndex}`}>
      <Box row wrap align="center" justify="space-between" gap={2}>
        <Text variant="bodyStrong">{t('workouts:session.set.title', { number: setIndex })}</Text>
        {/* El hueco está siempre: así, al guardar, el lector de pantalla dice «Guardada» sin ir a buscarlo. */}
        <Box accessibilityLiveRegion="polite">
          {saved === undefined ? null : (
            <Text variant="label" tone="secondary" testID={`set-saved-${exercise.id}-${setIndex}`}>
              {t('workouts:session.set.saved')}
            </Text>
          )}
        </Box>
      </Box>
      {previous === null ? null : (
        <PreviousSet
          set={previous}
          setIndex={setIndex}
          exercise={exercise}
          disabled={saved !== undefined}
          onUse={editor.copy}
        />
      )}
      <Box row wrap gap={2}>
        <Column min="field">
          <Controller
            control={editor.control}
            name="weight"
            render={({ field }) => (
              <Input
                testID={`set-weight-${exercise.id}-${setIndex}`}
                label={t('workouts:session.set.weight')}
                accessibilityLabel={editor.fieldName(t('workouts:session.set.weight'))}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="decimal"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={8}
                error={editor.errorText('weight')}
              />
            )}
          />
        </Column>
        <Column min="field">
          <Controller
            control={editor.control}
            name="reps"
            render={({ field }) => (
              <Input
                testID={`set-reps-${exercise.id}-${setIndex}`}
                label={t('workouts:session.set.reps')}
                accessibilityLabel={editor.fieldName(t('workouts:session.set.reps'))}
                placeholder={formatReps(exercise.repsMin, exercise.repsMax)}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="numeric"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={3}
                error={editor.errorText('reps')}
              />
            )}
          />
        </Column>
        <Column min="field">
          <Controller
            control={editor.control}
            name="rpe"
            render={({ field }) => (
              <Input
                testID={`set-rpe-${exercise.id}-${setIndex}`}
                label={t('workouts:session.set.rpe')}
                accessibilityLabel={editor.fieldName(t('workouts:session.set.rpe'))}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="decimal"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={4}
                error={editor.errorText('rpe')}
              />
            )}
          />
        </Column>
      </Box>
      <Box row wrap gap={2}>
        <Button
          testID={`set-save-${exercise.id}-${setIndex}`}
          label={
            saved === undefined
              ? t('workouts:session.set.save', { number: setIndex })
              : t('workouts:session.set.update', { number: setIndex })
          }
          accessibilityLabel={
            saved === undefined
              ? t('workouts:session.set.saveFor', { number: setIndex, name: exercise.name })
              : t('workouts:session.set.updateFor', { number: setIndex, name: exercise.name })
          }
          onPress={editor.submit}
          loading={editor.isPending}
        />
        {saved === undefined ? null : (
          <Button
            testID={`set-remove-${exercise.id}-${setIndex}`}
            variant="secondary"
            label={t('workouts:session.set.remove', { number: setIndex })}
            accessibilityLabel={t('workouts:session.set.removeFor', {
              number: setIndex,
              name: exercise.name,
            })}
            onPress={editor.confirmRemove}
            disabled={editor.isPending}
          />
        )}
      </Box>
    </Box>
  );
}
