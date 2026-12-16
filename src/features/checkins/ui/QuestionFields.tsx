import { Controller, type Control } from 'react-hook-form';
import type { KeyboardTypeOptions } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Checkbox, Input, RadioOption, Text } from '@/ui/primitives';

import { QUESTION_TYPES, type QuestionType } from '../domain/question';
import {
  QUESTION_HELP_MAX_LENGTH,
  QUESTION_LABEL_MAX_LENGTH,
  QUESTION_UNIT_MAX_LENGTH,
  isQuestionFormErrorCode,
  type QuestionFormValues,
} from '../domain/question-form';
import { useQuestionText } from './use-question-text';

type FormControl = Control<QuestionFormValues>;

type TextFieldName = 'label' | 'help' | 'min' | 'max' | 'step' | 'unit' | 'options' | 'maxLength';

type TextFieldProps = {
  control: FormControl;
  name: TextFieldName;
  label: string;
  testID: string;
  helper?: string;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
};

/** Un campo de texto del formulario de una pregunta, con el texto del código de su error (`checkins:question.validation`). */
function TextField({
  control,
  name,
  label,
  testID,
  helper,
  multiline,
  keyboardType,
  maxLength,
}: TextFieldProps) {
  const { t } = useTranslation(['checkins']);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Input
            testID={testID}
            label={label}
            value={field.value}
            onChangeText={field.onChange}
            autoCapitalize="sentences"
            multiline={multiline}
            keyboardType={keyboardType}
            maxLength={maxLength}
            helper={helper}
            error={
              isQuestionFormErrorCode(code) ? t(`checkins:question.validation.${code}`) : undefined
            }
          />
        );
      }}
    />
  );
}

/** Elegir el tipo de pregunta: un grupo de opciones excluyentes, cada una con su explicación. */
function TypeField({ control }: { control: FormControl }) {
  const { t } = useTranslation(['checkins']);
  const text = useQuestionText();
  return (
    <Controller
      control={control}
      name="type"
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Box gap={1}>
            <Text variant="label">{t('checkins:question.fields.type')}</Text>
            <Box accessibilityRole="radiogroup" testID="question-type">
              {QUESTION_TYPES.map((type) => (
                <RadioOption
                  key={type}
                  testID={`question-type-${type}`}
                  label={text.type(type)}
                  description={text.typeDescription(type)}
                  selected={field.value === type}
                  onSelect={() => {
                    field.onChange(type);
                  }}
                />
              ))}
            </Box>
            {isQuestionFormErrorCode(code) ? (
              <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                {t(`checkins:question.validation.${code}`)}
              </Text>
            ) : null}
          </Box>
        );
      }}
    />
  );
}

/** Los campos que solo tiene un tipo: el rango y la unidad de un número, las opciones de una lista, el máximo de un texto. */
function ConfigFields({ control, type }: { control: FormControl; type: QuestionType }) {
  const { t } = useTranslation(['checkins']);
  switch (type) {
    case 'number':
      return (
        <Box gap={3}>
          <TextField
            control={control}
            name="min"
            testID="question-min"
            label={t('checkins:question.fields.min')}
            keyboardType="decimal-pad"
          />
          <TextField
            control={control}
            name="max"
            testID="question-max"
            label={t('checkins:question.fields.max')}
            keyboardType="decimal-pad"
          />
          <TextField
            control={control}
            name="step"
            testID="question-step"
            label={t('checkins:question.fields.step')}
            keyboardType="decimal-pad"
          />
          <TextField
            control={control}
            name="unit"
            testID="question-unit"
            label={t('checkins:question.fields.unit')}
            maxLength={QUESTION_UNIT_MAX_LENGTH}
          />
        </Box>
      );
    case 'single_choice':
    case 'multi_choice':
      return (
        <TextField
          control={control}
          name="options"
          testID="question-options"
          label={t('checkins:question.fields.options')}
          helper={t('checkins:question.fields.optionsHint')}
          multiline
        />
      );
    case 'text':
      return (
        <TextField
          control={control}
          name="maxLength"
          testID="question-max-length"
          label={t('checkins:question.fields.maxLength')}
          helper={t('checkins:question.fields.maxLengthHint')}
          keyboardType="number-pad"
        />
      );
    case 'scale':
    case 'yes_no':
      return null;
  }
}

type Props = {
  control: FormControl;
  /** El tipo elegido ahora (`''` = sin elegir): decide qué campos de configuración salen. */
  type: QuestionType | '';
};

/** Todos los campos del formulario de una pregunta: tipo, texto, ayuda, obligatoria y los propios del tipo elegido. */
export function QuestionFields({ control, type }: Props) {
  const { t } = useTranslation(['checkins']);
  return (
    <Box gap={3}>
      <TypeField control={control} />
      <TextField
        control={control}
        name="label"
        testID="question-label"
        label={t('checkins:question.fields.label')}
        maxLength={QUESTION_LABEL_MAX_LENGTH}
      />
      <TextField
        control={control}
        name="help"
        testID="question-help"
        label={t('checkins:question.fields.help')}
        maxLength={QUESTION_HELP_MAX_LENGTH}
      />
      <Controller
        control={control}
        name="required"
        render={({ field }) => (
          <Checkbox
            testID="question-required"
            label={t('checkins:question.fields.required')}
            description={t('checkins:question.fields.requiredDescription')}
            checked={field.value}
            onCheckedChange={field.onChange}
          />
        )}
      />
      {type === '' ? null : <ConfigFields control={control} type={type} />}
    </Box>
  );
}
