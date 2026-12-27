import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { daysBetween } from '@/core/utils/local-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Box, Button, Card, RadioOption, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  comparisonCandidates,
  defaultCompanion,
  orderForComparison,
  type ProgressPhoto,
} from '../domain/photo-gallery';
import { usePhotos } from '../hooks/use-photos';
import { PhotoImage } from './PhotoImage';

/** Una de las dos fotos del comparador, con «Antes» o «Después» y su día encima. */
function ComparedPhoto({
  photo,
  label,
  testID,
}: {
  photo: ProgressPhoto;
  label: string;
  testID: string;
}) {
  const { t } = useTranslation(['photos']);
  return (
    <Box flex={1} gap={2} testID={testID}>
      <Text variant="label" accessibilityRole="header">
        {t('photos:compare.caption', { label, date: formatLocalDay(photo.localDate) })}
      </Text>
      <PhotoImage photo={photo} fit="contain" canRetry testID={`${testID}-image`} />
    </Box>
  );
}

/** Cuánto tiempo hay entre las dos fotos, en días de calendario (o que son del mismo día). */
function Elapsed({ before, after }: { before: ProgressPhoto; after: ProgressPhoto }) {
  const { t } = useTranslation(['photos']);
  const days = daysBetween(before.localDate, after.localDate);
  if (days === null) {
    return null;
  }
  return (
    <Text tone="secondary" testID="photo-compare-elapsed">
      {days === 0 ? t('photos:compare.sameDay') : t('photos:compare.elapsed', { count: days })}
    </Text>
  );
}

/**
 * Dos fotos de progreso de la MISMA postura, una al lado de la otra (T7.4, ADR 0061): la anterior a la izquierda («Antes») y la posterior
 * a la derecha («Después»), con los días que hay entre las dos. Se abre con una foto (`photoId`) y se propone la pareja más útil
 * (`defaultCompanion`: la más antigua, o la más reciente si ya lo es); la lista de abajo deja elegir otra. Con una sola foto de esa
 * postura no hay con qué comparar y lo dice.
 */
export function PhotoCompareScreen() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const params = useLocalSearchParams<{ photoId: string }>();
  const query = usePhotos();
  useRefreshErrorToast(query);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const photos = query.data;
  const photo = useMemo(
    () => photos?.find((candidate) => candidate.id === params.photoId),
    [photos, params.photoId],
  );
  const candidates = useMemo(
    () => (photo === undefined || photos === undefined ? [] : comparisonCandidates(photo, photos)),
    [photo, photos],
  );
  // La elegida, si sigue estando (puede haberse borrado); si no, la que se propone.
  const companion =
    photo === undefined
      ? null
      : (candidates.find((candidate) => candidate.id === chosenId) ??
        defaultCompanion(photo, candidates));

  let body: ReactNode;
  if (photos === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('photos:gallery.loading')}
        retryLabel={t('photos:gallery.retry')}
      />
    );
  } else if (photo === undefined) {
    body = (
      <Card testID="photo-compare-not-found">
        <Text accessibilityRole="alert">{t('photos:compare.notFound')}</Text>
        <Button
          variant="secondary"
          label={t('photos:compare.back')}
          onPress={() => {
            router.back();
          }}
        />
      </Card>
    );
  } else if (companion === null) {
    body = (
      <Card testID="photo-compare-none">
        <Text>{t('photos:compare.none')}</Text>
        <Button
          variant="secondary"
          label={t('photos:compare.back')}
          onPress={() => {
            router.back();
          }}
        />
      </Card>
    );
  } else {
    const { before, after } = orderForComparison(photo, companion);
    body = (
      <>
        <Box row gap={3} testID="photo-compare">
          <ComparedPhoto photo={before} label={t('photos:compare.before')} testID="photo-before" />
          <ComparedPhoto photo={after} label={t('photos:compare.after')} testID="photo-after" />
        </Box>
        <Elapsed before={before} after={after} />
        <Box
          gap={1}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('photos:compare.pick.label')}
        >
          <Text variant="heading">{t('photos:compare.pick.label')}</Text>
          {candidates.map((candidate) => (
            <RadioOption
              key={candidate.id}
              testID={`photo-compare-pick-${candidate.id}`}
              label={formatLocalDay(candidate.localDate)}
              selected={candidate.id === companion.id}
              onSelect={() => {
                setChosenId(candidate.id);
              }}
            />
          ))}
        </Box>
      </>
    );
  }

  return (
    <Screen density="client">
      <StackHeader title={t('photos:compare.title')} />
      {body}
    </Screen>
  );
}
