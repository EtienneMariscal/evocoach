import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus, useToast } from '@/features/feedback';
import { Box, Button, RadioOption, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  CHECKIN_WEEKDAYS,
  checkAssignment,
  initialChoice,
  type AssignmentChoice,
  type CheckinAssignment,
  type CheckinWeekday,
} from '../domain/assignment';
import { sortTemplates, type CheckinTemplateSummary } from '../domain/question';
import { useAssignCheckin, useCheckinAssignment } from '../hooks/use-checkin-assignment';
import { useCheckinTemplates } from '../hooks/use-checkins';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { useWeekdayText } from './use-weekday-text';

type FormProps = {
  clientId: string;
  /** Lo que tiene asignado ahora (o `null`) y los cuestionarios vigentes que se ofrecen, ya ordenados. */
  current: CheckinAssignment | null;
  templates: readonly CheckinTemplateSummary[];
};

/** Elegir el cuestionario y el día de la semana, y guardar. */
function AssignForm({ clientId, current, templates }: FormProps) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const { showError } = useToast();
  const weekdays = useWeekdayText();
  const assign = useAssignCheckin(clientId);
  const [choice, setChoice] = useState<AssignmentChoice>(() => initialChoice(current));
  const ids = useMemo(() => templates.map((template) => template.id), [templates]);
  const check = checkAssignment(choice, current, ids);

  const save = async () => {
    if (check.state !== 'ready') {
      return;
    }
    try {
      await assign.mutateAsync(check.input);
      router.back();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void save();
        },
      });
    }
  };

  const hint =
    check.state === 'incomplete'
      ? t('checkins:assignment.hint.incomplete')
      : check.state === 'unchanged'
        ? t('checkins:assignment.hint.unchanged')
        : null;

  return (
    <Screen density="pro">
      <Box gap={1}>
        <Text variant="heading">{t('checkins:assignment.templates.title')}</Text>
        {templates.length === 0 ? (
          <Box gap={3} testID="assign-checkin-no-templates">
            <Text tone="secondary">{t('checkins:assignment.templates.empty')}</Text>
            <Button
              variant="secondary"
              label={t('checkins:assignment.templates.create')}
              onPress={() => {
                router.push('/professional/checkin-template/new');
              }}
            />
          </Box>
        ) : (
          <Box accessibilityRole="radiogroup" testID="assign-checkin-templates">
            {templates.map((template) => (
              <RadioOption
                key={template.id}
                testID={`assign-checkin-template-${template.id}`}
                label={template.name}
                description={t('checkins:templates.row.questions', {
                  count: template.questionCount,
                })}
                selected={choice.templateId === template.id}
                disabled={assign.isPending}
                onSelect={() => {
                  setChoice((previous) => ({ ...previous, templateId: template.id }));
                }}
              />
            ))}
          </Box>
        )}
      </Box>
      <Box gap={1}>
        <Text variant="heading">{t('checkins:assignment.weekday.title')}</Text>
        <Text tone="secondary">{t('checkins:assignment.weekday.hint')}</Text>
        <Box accessibilityRole="radiogroup" testID="assign-checkin-weekdays">
          {CHECKIN_WEEKDAYS.map((day: CheckinWeekday) => (
            <RadioOption
              key={day}
              testID={`assign-checkin-weekday-${day}`}
              label={weekdays.name(day)}
              selected={choice.weekday === day}
              disabled={assign.isPending}
              onSelect={() => {
                setChoice((previous) => ({ ...previous, weekday: day }));
              }}
            />
          ))}
        </Box>
      </Box>
      {hint === null ? null : (
        <Text tone="secondary" testID="assign-checkin-hint" accessibilityLiveRegion="polite">
          {hint}
        </Text>
      )}
      <Button
        testID="assign-checkin-save"
        label={t('checkins:assignment.save')}
        disabled={check.state !== 'ready'}
        loading={assign.isPending}
        onPress={() => void save()}
        fullWidth
      />
    </Screen>
  );
}

/**
 * Asignar un cuestionario a un cliente y elegir el día de la semana en que lo recibe (T7.7, ADR 0064). El cliente llega por la ruta
 * (`/professional/client/<id>/checkin`, con el id de su CUENTA). Abre con lo que tiene asignado ahora; «Guardar» está desactivado
 * mientras falte algo o no cambie nada, y lo dice. Sin cuestionarios vigentes que ofrecer, lleva a crear uno.
 */
export function AssignCheckinScreen() {
  const { t } = useTranslation(['checkins']);
  const params = useLocalSearchParams<{ id: string }>();
  const clientId = routeParam(params.id);
  const assignment = useCheckinAssignment(clientId);
  const templates = useCheckinTemplates();
  useRefreshFailureToast(assignment);
  useRefreshFailureToast(templates);
  const sorted = useMemo(
    () => (templates.data === undefined ? [] : sortTemplates(templates.data)),
    [templates.data],
  );

  const header = <StackHeader title={t('checkins:assignment.screenTitle')} />;

  if (assignment.data === undefined) {
    return (
      <>
        {header}
        <Screen density="pro">
          <QueryStatus
            query={assignment}
            loadingMessage={t('checkins:assignment.loading')}
            retryLabel={t('checkins:assignment.retry')}
          />
        </Screen>
      </>
    );
  }
  if (templates.data === undefined) {
    return (
      <>
        {header}
        <Screen density="pro">
          <QueryStatus
            query={templates}
            loadingMessage={t('checkins:assignment.templates.loading')}
            retryLabel={t('checkins:assignment.retry')}
          />
        </Screen>
      </>
    );
  }
  return (
    <>
      {header}
      <AssignForm clientId={clientId} current={assignment.data} templates={sorted} />
    </>
  );
}
