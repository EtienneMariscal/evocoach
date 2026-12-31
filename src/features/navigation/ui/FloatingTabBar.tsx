import type { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useWindowDimensions } from 'react-native';

import { Box, Icon, TabButton, Text, type IconName } from '@/ui/primitives';
import { createStyles, useFontScale, useTheme, type Theme } from '@/ui/theme';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** El ancho medio de una letra de las etiquetas, en proporción a su tamaño. */
const LETTER_WIDTH = 0.55;

/** Si el nombre de la pestaña activa cabe entero junto a su icono, con las demás a su ancho mínimo. */
export function activeLabelFits(
  theme: Theme,
  {
    label,
    tabs,
    width,
    fontScale,
  }: { label: string; tabs: number; width: number; fontScale: number },
): boolean {
  const bar = Math.min(width, theme.size.maxContentWidth) - 2 * theme.space[4] - 2 * theme.space[1];
  const free = bar - (tabs - 1) * theme.size.touchTarget.min;
  const letter =
    theme.typography.label.fontSize * LETTER_WIDTH * Math.min(fontScale, theme.maxFixedScale.bar);
  return (
    theme.size.icon.md +
      theme.space[2] +
      2 * (theme.space[2] + theme.borderWidth.strong) +
      label.length * letter <=
    free
  );
}

const useStyles = createStyles((theme) => ({
  // Ocupa su sitio debajo de la pantalla, no encima: el final de una lista o de un formulario nunca queda tapado.
  dock: { backgroundColor: theme.color.bg.canvas, paddingTop: theme.space[2] },
  bar: {
    minHeight: theme.size.tabBar,
    width: '100%',
    maxWidth: theme.size.maxContentWidth,
    alignSelf: 'center',
  },
}));

/**
 * La barra de pestañas del diseño (ADR 0104): una píldora con un icono por pestaña; la activa lleva además su nombre sobre un tinte de marca.
 * Con la letra grande en una pantalla estrecha el nombre no cabe y queda el icono: la cabecera lo repite y el lector de pantalla lo dice siempre.
 */
export function FloatingTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
  icons,
}: TabBarProps & { icons: Readonly<Record<string, IconName>> }) {
  const theme = useTheme();
  const styles = useStyles();
  const fontScale = useFontScale();
  const { width } = useWindowDimensions();

  return (
    <Box
      style={[
        styles.dock,
        {
          paddingLeft: insets.left + theme.space[4],
          paddingRight: insets.right + theme.space[4],
          paddingBottom: insets.bottom + theme.space[2],
        },
      ]}
    >
      <Box
        row
        align="center"
        justify="space-around"
        paddingX={1}
        background="surface"
        radius="full"
        elevation={2}
        style={styles.bar}
        testID="tab-bar"
      >
        {state.routes.map((route, index) => {
          const focused = index === state.index;
          const options = descriptors[route.key]?.options;
          const label = options?.title ?? route.name;
          const icon = icons[route.name];
          const showLabel =
            focused &&
            activeLabelFits(theme, {
              label,
              tabs: state.routes.length,
              width: width - insets.left - insets.right,
              fontScale,
            });
          return (
            <TabButton
              key={route.key}
              label={label}
              focused={focused}
              testID={options?.tabBarButtonTestID}
              onPress={() => {
                const event = emitter.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event.defaultPrevented) {
                  navigateToTab(route.key);
                }
              }}
            >
              {icon === undefined ? null : (
                <Icon name={icon} tone={focused ? 'brand' : 'secondary'} />
              )}
              {showLabel ? (
                <Text
                  variant="label"
                  tone="brand"
                  maxFontSizeMultiplier={theme.maxFixedScale.bar}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              ) : null}
            </TabButton>
          );
        })}
      </Box>
    </Box>
  );
}
