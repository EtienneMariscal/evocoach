import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { useDebouncedValue } from '@/core/hooks/use-debounced-value';
import { isWaitingForNetwork } from '@/core/query';
import { formatDecimal } from '@/core/utils/format-number';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, ListItem, Screen, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import {
  FOOD_SEARCH_DEBOUNCE_MS,
  mayHaveMoreFoods,
  normalizeFoodQuery,
  type Food,
} from '../domain/food';
import { useFoodSearch } from '../hooks/use-food-search';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  footer: { paddingTop: theme.density.pro.cardGap, gap: theme.space[2] },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

type RowProps = {
  food: Food;
  /** Abre la edición. Solo se pasa en los alimentos propios: los del catálogo no se editan. */
  onEdit?: (food: Food) => void;
};

function Row({ food, onEdit }: RowProps) {
  const { t } = useTranslation(['library']);
  const title =
    food.brand === null
      ? food.name
      : t('library:foods.row.titleWithBrand', { name: food.name, brand: food.brand });
  const subtitle = t('library:foods.row.macros', {
    kcal: formatDecimal(food.kcal, 0),
    protein: formatDecimal(food.proteinG, 1),
    carbs: formatDecimal(food.carbsG, 1),
    fat: formatDecimal(food.fatG, 1),
  });
  return (
    <ListItem
      testID={`food-${food.id}`}
      title={title}
      subtitle={subtitle}
      onPress={
        onEdit === undefined
          ? undefined
          : () => {
              onEdit(food);
            }
      }
      // Pulsable, la fila se lee entera como un botón: sin esto se perdería la etiqueta «Propio».
      accessibilityLabel={
        onEdit === undefined
          ? undefined
          : t('library:foods.row.ownLabel', { title, details: subtitle })
      }
      accessibilityHint={onEdit === undefined ? undefined : t('library:foods.editHint')}
      trailing={
        food.isOwn ? (
          <Text variant="label" tone="brand">
            {t('library:foods.own')}
          </Text>
        ) : undefined
      }
    />
  );
}

/**
 * Los alimentos del profesional (T4.2): el catálogo y los suyos, con búsqueda por nombre sin tildes ni mayúsculas (RPC
 * `search_foods`, ADR 0029) y retraso de 250 ms tras la última tecla (plan §8.1). Es una `FlashList` (plan §3.1). Sin texto lista
 * los primeros por orden alfabético. La lista solo trae los primeros 50: si llena el tope, un aviso pide afinar el texto (no hay
 * paginación: con el catálogo completo, escribir más letras reduce los resultados mucho antes de que haga falta). «Nuevo
 * alimento» crea uno propio y tocar un alimento propio lo edita (T4.3, ADR 0030); los del catálogo no se editan. El catálogo
 * llega con T4.4: hasta entonces la lista solo tiene lo que cree el profesional.
 */
type Props = {
  /** El selector de sección de la Biblioteca (T4.5); sin él, la pantalla enseña su propio título. */
  switcher?: ReactNode;
};

export function FoodsScreen({ switcher }: Props) {
  const { t } = useTranslation(['library', 'errors']);
  const theme = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { showError } = useToast();
  const [text, setText] = useState('');
  const debounced = useDebouncedValue(text, FOOD_SEARCH_DEBOUNCE_MS);
  const search = useFoodSearch(debounced);
  const { refetch } = search;
  const foods = search.data;

  // Un refresco que falla con la lista ya cargada deja la lista (obsoleta) y avisa, una vez por fallo.
  const refreshError = search.isError && foods !== undefined ? search.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);

  // «Buscando»: se espera la respuesta para un texto nuevo (se ve la lista del anterior) o el texto aún no ha salido del retraso.
  const searching =
    foods !== undefined &&
    (search.isPlaceholderData || normalizeFoodQuery(text) !== normalizeFoodQuery(debounced));

  const failure: AppErrorCode | null =
    foods !== undefined
      ? null
      : search.isError
        ? mapSupabaseError(search.error).code
        : isWaitingForNetwork(search)
          ? 'network'
          : null;

  const header = (
    <View style={styles.header}>
      {switcher ?? <Text variant="heading">{t('library:foods.title')}</Text>}
      <Button
        label={t('library:foods.new')}
        onPress={() => {
          router.push('/professional/food/new');
        }}
        fullWidth
      />
      <Input
        label={t('library:foods.search.label')}
        helper={t('library:foods.search.hint')}
        value={text}
        onChangeText={setText}
        inputMode="search"
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {foods === undefined ? null : (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {searching
            ? t('library:foods.searching')
            : t('library:foods.count', { count: foods.length })}
        </Text>
      )}
    </View>
  );

  const empty =
    failure !== null ? (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={t('library:foods.retry')}
          onPress={() => {
            void search.refetch();
          }}
        />
      </Box>
    ) : foods === undefined ? (
      <Box row align="center" gap={3}>
        <ActivityIndicator color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('library:foods.loading')}
        </Text>
      </Box>
    ) : searching ? null : (
      <Text tone="secondary">
        {normalizeFoodQuery(debounced) === ''
          ? t('library:foods.empty')
          : t('library:foods.noMatch')}
      </Text>
    );

  // La licencia de Open Food Facts (ODbL) exige citar la fuente donde se usan sus datos: se dice mientras haya alguno en la lista.
  const showMore = foods !== undefined && !searching && mayHaveMoreFoods(foods);
  const showAttribution = foods?.some((food) => food.source === 'off') === true;
  const footer =
    showMore || showAttribution ? (
      <View style={styles.footer}>
        {showMore ? <Text tone="secondary">{t('library:foods.more')}</Text> : null}
        {showAttribution ? (
          <Text tone="secondary">{t('library:foods.attribution.off')}</Text>
        ) : null}
      </View>
    ) : null;

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="foods-list"
        data={foods ?? []}
        keyExtractor={(food) => food.id}
        renderItem={({ item }) => (
          <Row
            food={item}
            onEdit={
              item.isOwn
                ? (food) => {
                    router.push(`/professional/food/${food.id}`);
                  }
                : undefined
            }
          />
        )}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={search.isRefetching && !search.isPlaceholderData}
        onRefresh={() => {
          void search.refetch();
        }}
      />
    </Screen>
  );
}
