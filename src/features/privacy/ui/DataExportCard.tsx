import { useRef } from 'react';
import { Linking } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLongDate, formatTime } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';
import type { Role } from '@/features/onboarding';
import { Button, Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import { useDataExport } from '../hooks/use-data-export';

/**
 * Llevarse una copia de los datos de la cuenta (T9.6, ADR 0091): se prepara y, cuando está, se descarga con el navegador del móvil, que la guarda donde
 * la persona elija. Los datos van en un archivo y las fotos en los que hagan falta.
 */
export function DataExportCard({ role, density }: { role: Role; density: Density }) {
  const { t } = useTranslation(['privacy']);
  const { copy, prepare, prepared, downloadUrl, downloading } = useDataExport();
  const { showError } = useToast();
  // Una cosa a la vez: lo pendiente llega con el siguiente dibujo y dos pulsaciones seguidas cabrían antes.
  const sending = useRef(false);

  const send = async (action: () => Promise<void>): Promise<void> => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    try {
      await action();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void send(action);
        },
      });
    } finally {
      sending.current = false;
    }
  };

  const fileLabel = (file: number, total: number): string => {
    if (file === 1) {
      return t('privacy:export.data');
    }
    return total === 2
      ? t('privacy:export.photos')
      : t('privacy:export.photosPart', { part: file - 1, total: total - 1 });
  };

  return (
    <Card density={density} testID="data-export-card">
      <Text variant="heading" accessibilityRole="header">
        {t('privacy:export.title')}
      </Text>
      <Text tone="secondary">
        {role === 'client' ? t('privacy:export.client') : t('privacy:export.professional')}
      </Text>
      {copy === null || copy.expiresAt === null ? (
        <>
          {prepared === null ? null : (
            <Text accessibilityLiveRegion="polite" testID="data-export-progress">
              {t('privacy:export.preparing', { count: prepared })}
            </Text>
          )}
          <Button
            testID="data-export-prepare"
            variant="secondary"
            label={t('privacy:export.prepare')}
            loading={prepared !== null}
            onPress={() => {
              void send(prepare);
            }}
          />
        </>
      ) : (
        <>
          <Text variant="bodyStrong" accessibilityLiveRegion="polite" testID="data-export-ready">
            {t('privacy:export.ready', {
              date: formatLongDate(copy.expiresAt),
              time: formatTime(copy.expiresAt),
            })}
          </Text>
          <Text>{t('privacy:export.warning')}</Text>
          {Array.from({ length: copy.files }, (_, index) => index + 1).map((file) => (
            <Button
              key={file}
              testID={`data-export-download-${file}`}
              variant="secondary"
              label={fileLabel(file, copy.files)}
              loading={downloading === file}
              disabled={downloading !== null}
              onPress={() => {
                void send(async () => {
                  await Linking.openURL(await downloadUrl(file));
                });
              }}
            />
          ))}
        </>
      )}
    </Card>
  );
}
