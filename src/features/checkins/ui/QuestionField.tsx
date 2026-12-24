import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Button, Checkbox, Input, RadioOption, Text } from '@/ui/primitives';

import {
  NUMBER_ANSWER_DECIMALS,
  SCALE_VALUES,
  TEXT_ANSWER_MAX_LENGTH,
  type AnswerErrorCode,
  type AnswerField,
} from '../domain/answers';
import type { CheckinQuestion } from '../domain/question';
import { useQuestionText } from './use-question-text';

type Props = {
  question: CheckinQuestion;
  /** Lo que hay en el campo; `undefined` si el formulario aún no lo registró. */
  value: AnswerField | undefined;
  onChange: (value: AnswerField) => void;
  /** El error del campo (de `answerError`), si lo hay. */
  error: AnswerErrorCode | undefined;
};

/** Lo más que se escribe en un campo numérico: ocho cifras, la coma y cuatro decimales caben de sobra. */
const NUMBER_INPUT_MAX_CHARS = 16;

const optionsOf = (question: CheckinQuestion): readonly string[] => question.config.options ?? [];

/** El texto de la pregunta y su ayuda, encima de las opciones (en un campo de escribir, los lleva el propio campo). */
function Heading({ question }: { question: CheckinQuestion }) {
  return (
    <Box gap={1}>
      <Text variant="bodyStrong">{question.label}</Text>
      {question.help === null ? null : <Text tone="secondary">{question.help}</Text>}
    </Box>
  );
}

/** Si es obligatoria y lo que pide cada tipo (unidad, rango, tope de caracteres, varias opciones): una línea cada cosa. */
function Meta({ question }: { question: CheckinQuestion }) {
  const { t } = useTranslation(['checkins']);
  const text = useQuestionText();
  const { min, max, unit, max_length: maxLength } = question.config;
  return (
    <Box row wrap gap={3}>
      <Text variant="caption" tone="secondary">
        {text.requirement(question.required)}
      </Text>
      {question.type === 'number' && unit !== undefined ? (
        <Text variant="caption" tone="secondary">
          {t('checkins:client.form.number.unit', { unit })}
        </Text>
      ) : null}
      {question.type === 'number' && min !== undefined && max !== undefined ? (
        <Text variant="caption" tone="secondary">
          {t('checkins:client.form.number.range', {
            min: formatDecimal(min, NUMBER_ANSWER_DECIMALS),
            max: formatDecimal(max, NUMBER_ANSWER_DECIMALS),
          })}
        </Text>
      ) : null}
      {question.type === 'number' && min !== undefined && max === undefined ? (
        <Text variant="caption" tone="secondary">
          {t('checkins:client.form.number.min', {
            min: formatDecimal(min, NUMBER_ANSWER_DECIMALS),
          })}
        </Text>
      ) : null}
      {question.type === 'number' && max !== undefined && min === undefined ? (
        <Text variant="caption" tone="secondary">
          {t('checkins:client.form.number.max', {
            max: formatDecimal(max, NUMBER_ANSWER_DECIMALS),
          })}
        </Text>
      ) : null}
      {question.type === 'text' ? (
        <Text variant="caption" tone="secondary">
          {t('checkins:client.form.text.limit', { count: maxLength ?? TEXT_ANSWER_MAX_LENGTH })}
        </Text>
      ) : null}
      {question.type === 'multi_choice' ? (
        <Text variant="caption" tone="secondary">
          {t('checkins:client.form.multiple')}
        </Text>
      ) : null}
    </Box>
  );
}

/** El texto de un error de campo, con el rango o el tope de la pregunta cuando el texto los lleva. */
function useErrorText(question: CheckinQuestion) {
  const { t } = useTranslation(['checkins']);
  const { min, max, max_length: maxLength } = question.config;
  return (code: AnswerErrorCode) =>
    t(`checkins:client.form.errors.${code}`, {
      min: min === undefined ? '' : formatDecimal(min, NUMBER_ANSWER_DECIMALS),
      max: max === undefined ? '' : formatDecimal(max, NUMBER_ANSWER_DECIMALS),
      limit: maxLength ?? TEXT_ANSWER_MAX_LENGTH,
    });
}

function ErrorLine({ message }: { message: string }) {
  return (
    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

/** Las preguntas de una sola respuesta que no son obligatorias se pueden dejar sin responder: aquí se borra la elegida. */
function ClearAnswer({ question, onClear }: { question: CheckinQuestion; onClear: () => void }) {
  const { t } = useTranslation(['checkins']);
  return (
    <Box row>
      <Button
        testID={`checkin-q-${question.id}-clear`}
        variant="ghost"
        label={t('checkins:client.form.clear')}
        accessibilityLabel={t('checkins:client.form.clearFor', { label: question.label })}
        onPress={onClear}
      />
    </Box>
  );
}

/**
 * El campo de una pregunta de un check-in según su tipo (T7.9, ADR 0066): escala del 1 al 10 (botones), número, sí/no y opción única
 * (opciones de una), opción múltiple (casillas) y texto. Cada uno con su obligatoriedad y lo que pide, y con su error debajo (el
 * texto del código, nunca solo el color). Una pregunta opcional de una sola respuesta lleva «Borrar mi respuesta» cuando hay una.
 */
export function QuestionField({ question, value, onChange, error }: Props) {
  const { t } = useTranslation(['checkins']);
  const errorText = useErrorText(question);
  const testID = `checkin-q-${question.id}`;
  const errorMessage = error === undefined ? undefined : errorText(error);

  if (question.type === 'number' || question.type === 'text') {
    const typing =
      question.type === 'number'
        ? ({
            inputMode: 'decimal',
            maxLength: NUMBER_INPUT_MAX_CHARS,
            autoCapitalize: 'none',
          } as const)
        : ({
            multiline: true,
            maxLength: question.config.max_length ?? TEXT_ANSWER_MAX_LENGTH,
            autoCapitalize: 'sentences',
          } as const);
    return (
      <Box gap={2}>
        <Input
          testID={testID}
          label={question.label}
          {...(question.help === null ? {} : { helper: question.help })}
          value={typeof value === 'string' ? value : ''}
          onChangeText={onChange}
          autoCorrect={false}
          {...typing}
          {...(errorMessage === undefined ? {} : { error: errorMessage })}
        />
        <Meta question={question} />
      </Box>
    );
  }

  const answered =
    value !== null && value !== undefined && (!Array.isArray(value) || value.length > 0);
  const canClear = !question.required && answered && question.type !== 'multi_choice';

  let field;
  if (question.type === 'scale') {
    field = (
      <Box
        row
        wrap
        gap={2}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('checkins:client.form.scale.group', { label: question.label })}
      >
        {SCALE_VALUES.map((scaleValue) => {
          const selected = value === scaleValue;
          return (
            <Button
              key={scaleValue}
              testID={`checkin-q-${question.id}-${String(scaleValue)}`}
              variant={selected ? 'primary' : 'secondary'}
              label={String(scaleValue)}
              accessibilityLabel={
                selected
                  ? t('checkins:client.form.scale.selected', {
                      label: question.label,
                      value: scaleValue,
                    })
                  : t('checkins:client.form.scale.option', {
                      label: question.label,
                      value: scaleValue,
                    })
              }
              onPress={() => {
                onChange(scaleValue);
              }}
            />
          );
        })}
      </Box>
    );
  } else if (question.type === 'yes_no') {
    field = (
      <Box accessibilityRole="radiogroup" accessibilityLabel={question.label}>
        <RadioOption
          testID={`${testID}-yes`}
          label={t('checkins:client.form.yes')}
          selected={value === true}
          onSelect={() => {
            onChange(true);
          }}
        />
        <RadioOption
          testID={`${testID}-no`}
          label={t('checkins:client.form.no')}
          selected={value === false}
          onSelect={() => {
            onChange(false);
          }}
        />
      </Box>
    );
  } else if (question.type === 'single_choice') {
    field = (
      <Box accessibilityRole="radiogroup" accessibilityLabel={question.label}>
        {optionsOf(question).map((option, index) => (
          <RadioOption
            key={option}
            testID={`${testID}-option-${String(index)}`}
            label={option}
            selected={value === option}
            onSelect={() => {
              onChange(option);
            }}
          />
        ))}
      </Box>
    );
  } else {
    const chosen = Array.isArray(value) ? value : [];
    field = (
      <Box>
        {optionsOf(question).map((option, index) => (
          <Checkbox
            key={option}
            testID={`${testID}-option-${String(index)}`}
            label={option}
            checked={chosen.includes(option)}
            onCheckedChange={(checked) => {
              onChange(
                checked ? [...chosen, option] : chosen.filter((selected) => selected !== option),
              );
            }}
          />
        ))}
      </Box>
    );
  }

  return (
    <Box gap={2}>
      <Heading question={question} />
      {field}
      {canClear ? (
        <ClearAnswer
          question={question}
          onClear={() => {
            onChange(null);
          }}
        />
      ) : null}
      <Meta question={question} />
      {errorMessage === undefined ? null : <ErrorLine message={errorMessage} />}
    </Box>
  );
}
