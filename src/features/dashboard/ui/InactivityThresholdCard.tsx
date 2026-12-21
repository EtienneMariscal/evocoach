import { useEffect, useRef, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { queryFailureCode } from '@/core/query';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Input, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import {
  isThresholdChange,
  parseInactivityThreshold,
  type InactivityThresholdError,
} from '../domain/inactivity-threshold';
import {
  useInactivityThreshold,
  useSaveInactivityThreshold,
} from '../hooks/use-inactivity-threshold';

/**
 * El umbral de inactividad del profesional (T8.4, ADR 0072), para sus ajustes: los días, de 1 a 30, a partir de los cuales el Panel
 * marca a un cliente como inactivo. Se guarda con el botón (no al teclear: un número a medias, como «1» de camino a «14», cambiaría
 * el Panel de otra persona a otra cosa); mientras el texto no es válido o es el que ya está guardado, el botón está desactivado. Si
 * falla al guardar, el aviso lleva el texto de su código y «Reintentar», y el campo conserva lo escrito.
 */
export function InactivityThresholdCard({ density }: { density: Density }) {
  const { t } = useTranslation(['dashboard', 'errors']);
  const threshold = useInactivityThreshold();
  const { save, isPending } = useSaveInactivityThreshold();
  const { showError } = useToast();
  // Lo escrito, o `null` si aún no se ha tocado el campo (entonces se ve lo guardado). Tras guardar vuelve a `null`.
  const [draft, setDraft] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  // Un envío a la vez: `isPending` llega con el siguiente dibujo y dos pulsaciones seguidas (o «Hecho» y el botón) cabrían antes.
  const sending = useRef(false);

  const saved = threshold.data;
  const failure = queryFailureCode(threshold);
  const text = draft ?? (saved === undefined ? '' : String(saved));
  const parsed = parseInactivityThreshold(text);

  const errorText = (code: InactivityThresholdError): string => {
    switch (code) {
      case 'required':
        return t('dashboard:threshold.validation.required');
      case 'invalid':
        return t('dashboard:threshold.validation.invalid');
      case 'range':
        return t('dashboard:threshold.validation.range');
    }
  };

  // Lo que enseña el campo AHORA: «Reintentar» del aviso puede llegar con otro número ya escrito y manda ese, no el del fallo.
  const shown = useRef(text);
  useEffect(() => {
    shown.current = text;
  }, [text]);

  const submit = async (): Promise<void> => {
    const input = parseInactivityThreshold(shown.current);
    // «Hecho» en el teclado también llega aquí: lo que no vale, o es lo ya guardado, no se envía.
    if (!input.ok || input.days === saved || sending.current) {
      return;
    }
    sending.current = true;
    try {
      await save(input.days);
      setDraft(null);
      setJustSaved(true);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submit();
        },
      });
    } finally {
      sending.current = false;
    }
  };

  return (
    <Card density={density} testID="inactivity-threshold">
      <Text variant="heading" accessibilityRole="header">
        {t('dashboard:threshold.title')}
      </Text>
      <Text tone="secondary">{t('dashboard:threshold.description')}</Text>
      {failure !== null ? (
        <Box gap={3}>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(`errors:${failure}`)}
          </Text>
          <Button
            testID="inactivity-threshold-retry"
            variant="secondary"
            label={t('dashboard:threshold.retry')}
            onPress={() => {
              void threshold.refetch();
            }}
          />
        </Box>
      ) : saved === undefined ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('dashboard:threshold.loading')}
        </Text>
      ) : (
        <Box gap={3}>
          <Input
            testID="inactivity-threshold-input"
            label={t('dashboard:threshold.label')}
            helper={t('dashboard:threshold.helper')}
            value={text}
            onChangeText={(next) => {
              setDraft(next);
              setJustSaved(false);
            }}
            inputMode="numeric"
            autoCorrect={false}
            autoCapitalize="none"
            maxLength={3}
            returnKeyType="done"
            onSubmitEditing={() => {
              void submit();
            }}
            error={parsed.ok ? undefined : errorText(parsed.error)}
          />
          <Button
            testID="inactivity-threshold-save"
            label={t('dashboard:threshold.save')}
            disabled={!isThresholdChange(text, saved)}
            loading={isPending}
            onPress={() => {
              void submit();
            }}
          />
          {justSaved ? (
            <Text
              tone="success"
              accessibilityLiveRegion="polite"
              testID="inactivity-threshold-saved"
            >
              {t('dashboard:threshold.saved')}
            </Text>
          ) : null}
        </Box>
      )}
    </Card>
  );
}
