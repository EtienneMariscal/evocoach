import { useTranslation } from '@/core/i18n';
import { Box, Chip } from '@/ui/primitives';

import type { ClientFilter } from '../domain/client-filters';
import type { ClientFilterState } from '../hooks/use-client-filter';

/** Los filtros de la lista (ADR 0106). En varias líneas y no en una que se desplaza, para que se vean todos. Con uno solo no hay nada que elegir. */
export function ClientFilters({ filter }: { filter: ClientFilterState }) {
  const { t } = useTranslation(['clients']);
  const { options, selected, select } = filter;
  if (options.length < 2) {
    return null;
  }
  const names: Record<ClientFilter, string> = {
    all: t('clients:filters.all'),
    checkins: t('clients:filters.checkins'),
    inactive: t('clients:filters.inactive'),
    diet: t('clients:filters.diet'),
    routine: t('clients:filters.routine'),
  };
  return (
    <Box
      row
      wrap
      gap={2}
      // Cada `Chip` ya deja aire por arriba y por abajo: lo que se toca es más alto que el dibujo.
      style={{ rowGap: 0 }}
      accessibilityRole="radiogroup"
      accessibilityLabel={t('clients:filters.title')}
    >
      {options.map(({ filter: option, count }) => {
        const name = names[option];
        return (
          <Chip
            key={option}
            testID={`clients-filter-${option}`}
            label={count === null ? name : t('clients:filters.withCount', { name, count })}
            accessibilityLabel={count === null ? name : t('clients:filters.a11y', { name, count })}
            selected={option === selected}
            onSelect={() => {
              select(option);
            }}
          />
        );
      })}
    </Box>
  );
}
