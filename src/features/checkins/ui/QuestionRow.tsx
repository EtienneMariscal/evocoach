import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';

import type { CheckinQuestion, MoveDirection } from '../domain/question';
import { useQuestionText } from './use-question-text';

type Props = {
  question: CheckinQuestion;
  /** Su lugar en el cuestionario (0 = la primera) y cuántas hay. */
  index: number;
  total: number;
  /** Mientras se escribe algo en el cuestionario, ningún botón se puede volver a pulsar. */
  busy: boolean;
  onEdit: () => void;
  onMove: (direction: MoveDirection) => void;
  onRemove: () => void;
};

/**
 * Una pregunta del constructor (T7.6, ADR 0063): su texto, el tipo y si es obligatoria (en texto, no solo en color), «Editar» y un
 * botón «Opciones» que abre subir, bajar y quitar (así la fila no lleva cinco botones). Subir y bajar se desactivan en los extremos:
 * el estado se lee, no solo se ve.
 */
export function QuestionRow({ question, index, total, busy, onEdit, onMove, onRemove }: Props) {
  const { t } = useTranslation(['checkins']);
  const text = useQuestionText();
  const [open, setOpen] = useState(false);
  const name = question.label;
  const id = question.id;
  return (
    <Card density="pro" testID={`question-${id}`}>
      <Text variant="caption" tone="secondary">
        {t('checkins:builder.row.position', { number: index + 1, total })}
      </Text>
      <Text variant="bodyStrong">{name}</Text>
      <Text tone="secondary">
        {t('checkins:builder.row.subtitle', {
          type: text.type(question.type),
          requirement: text.requirement(question.required),
        })}
      </Text>
      <Box row wrap gap={2}>
        <Button
          testID={`question-edit-${id}`}
          variant="secondary"
          label={t('checkins:builder.actions.edit')}
          accessibilityLabel={t('checkins:builder.actions.editFor', { name })}
          disabled={busy}
          onPress={onEdit}
        />
        <Button
          testID={`question-options-${id}`}
          variant="ghost"
          label={open ? t('checkins:builder.actions.close') : t('checkins:builder.actions.open')}
          accessibilityLabel={
            open
              ? t('checkins:builder.actions.closeFor', { name })
              : t('checkins:builder.actions.openFor', { name })
          }
          onPress={() => {
            setOpen((current) => !current);
          }}
        />
      </Box>
      {open ? (
        <Box row wrap gap={2} testID={`question-actions-${id}`}>
          <Button
            testID={`question-up-${id}`}
            variant="secondary"
            label={t('checkins:builder.actions.up')}
            accessibilityLabel={t('checkins:builder.actions.upFor', { name })}
            disabled={busy || index === 0}
            onPress={() => {
              onMove('up');
            }}
          />
          <Button
            testID={`question-down-${id}`}
            variant="secondary"
            label={t('checkins:builder.actions.down')}
            accessibilityLabel={t('checkins:builder.actions.downFor', { name })}
            disabled={busy || index === total - 1}
            onPress={() => {
              onMove('down');
            }}
          />
          <Button
            testID={`question-remove-${id}`}
            variant="danger"
            label={t('checkins:builder.actions.remove')}
            accessibilityLabel={t('checkins:builder.actions.removeFor', { name })}
            disabled={busy}
            onPress={onRemove}
          />
        </Box>
      ) : null}
    </Card>
  );
}
