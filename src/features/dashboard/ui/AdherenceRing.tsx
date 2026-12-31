import { useTranslation } from '@/core/i18n';
import { adherenceLevel } from '@/features/adherence';
import { Box, ProgressRing, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { useDashboard } from '../hooks/use-dashboard';

/** El anillo pequeño de una fila, al lado de su porcentaje. Con acento si la adherencia es alta; la baja la dice su aviso, con texto. */
export function AdherenceMark({ percent }: { percent: number }) {
  return (
    <ProgressRing size="sm" ratio={percent / 100} accent={adherenceLevel(percent) === 'high'} />
  );
}

/**
 * La adherencia de un cliente en un anillo, para la cabecera de su ficha (ADR 0106). Sale de su fila del Panel, como `ClientStatusCard`. Sin
 * dato (nada planificado, aún leyendo o fuera del tope del Panel) no hay anillo: uno vacío parecería un 0 %.
 */
export function ClientAdherenceRing({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['dashboard']);
  const theme = useTheme();
  const { rows } = useDashboard();
  const percent = rows?.find((row) => row.clientId === clientId)?.adherence7d ?? null;
  if (percent === null) {
    return null;
  }
  const value = t('dashboard:row.adherencePercent', { percent });
  return (
    <Box
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('dashboard:kpi.a11y', { label: t('dashboard:row.adherence'), value })}
      testID="client-adherence-ring"
    >
      <ProgressRing size="md" ratio={percent / 100} accent={adherenceLevel(percent) === 'high'}>
        <Text variant="label" numeric maxFontSizeMultiplier={theme.maxFixedScale.bar}>
          {value}
        </Text>
      </ProgressRing>
    </Box>
  );
}
