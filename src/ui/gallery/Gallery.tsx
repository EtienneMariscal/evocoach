/* eslint-disable i18next/no-literal-string -- galería interna de desarrollo: solo se monta con __DEV__ y no la ve ningún usuario */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import {
  Box,
  Button,
  Card,
  Checkbox,
  Icon,
  Input,
  ListItem,
  RadioOption,
  Screen,
  Segment,
  SegmentedControl,
  Text,
  type TextTone,
} from '../primitives';
import {
  createStyles,
  useTheme,
  useThemePreference,
  type ThemePreference,
  type TypographyRole,
} from '../theme';
import { ICON_PATHS, type IconName } from '../primitives/icon-paths';

const ROLES: TypographyRole[] = [
  'display',
  'numberLarge',
  'title',
  'heading',
  'body',
  'bodyStrong',
  'secondary',
  'label',
  'button',
  'caption',
];
/** Los roles de dato grande se enseñan con un número, que es para lo que están. */
const NUMBER_ROLES: readonly TypographyRole[] = ['display', 'numberLarge'];
const TONES: TextTone[] = ['primary', 'secondary', 'brand', 'success', 'warning', 'danger', 'info'];
const PREFERENCES: ThemePreference[] = ['system', 'light', 'dark'];

const useStyles = createStyles((theme) => ({
  swatchRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3] },
  swatch: {
    width: theme.size.touchTarget.min,
    height: theme.size.icon.md,
    borderRadius: theme.radius.sm,
    borderWidth: theme.borderWidth.default,
    borderColor: theme.color.border.default,
  },
  spaceBar: { height: theme.size.icon.sm, backgroundColor: theme.color.brand.primary },
  list: { borderRadius: theme.radius.md, overflow: 'hidden', gap: theme.space[1] },
}));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box gap={3}>
      <Text variant="heading">{title}</Text>
      {children}
    </Box>
  );
}

/**
 * Galería interna de desarrollo: todas las primitivas de `src/ui`, en el tema claro y en el oscuro, para comprobar a ojo (y
 * con la fuente del sistema al máximo y TalkBack) que nada se rompe. Ruta: `/dev/gallery`.
 */
export function Gallery() {
  const theme = useTheme();
  const styles = useStyles();
  const { preference, setPreference } = useThemePreference();
  const [presses, setPresses] = useState(0);
  const [email, setEmail] = useState('');
  const [accepted, setAccepted] = useState(false);
  const press = () => setPresses((count) => count + 1);

  return (
    <Screen testID="gallery">
      <Text variant="title">Galería de componentes</Text>
      <Text tone="secondary">Pulsaciones: {presses}</Text>

      <Section title="Tema">
        <Box row wrap gap={2}>
          {PREFERENCES.map((option) => (
            <Button
              key={option}
              label={option}
              variant={option === preference ? 'primary' : 'secondary'}
              accessibilityHint="Cambia el tema de la app"
              onPress={() => setPreference(option)}
            />
          ))}
        </Box>
      </Section>

      <Section title="Tipografía">
        {ROLES.map((role) => (
          <Text key={role} variant={role}>
            {NUMBER_ROLES.includes(role) ? `${role}: 68,4` : `${role}: Dieta de 2.150 kcal`}
          </Text>
        ))}
        <Text numeric>Cifras tabulares: 1.111 · 8.888 · 72,5 kg</Text>
      </Section>

      <Section title="Colores de texto">
        {TONES.map((tone) => (
          <Text key={tone} tone={tone}>
            {tone}
          </Text>
        ))}
      </Section>

      <Section title="Botones">
        <Button label="Primario" onPress={press} />
        <Button label="Secundario" variant="secondary" onPress={press} />
        <Button label="Texto" variant="ghost" onPress={press} />
        <Button label="Eliminar" variant="danger" onPress={press} />
        <Button label="Desactivado" disabled onPress={press} />
        <Button label="Guardando" loading onPress={press} />
        <Button label="Con icono" icon="play" onPress={press} />
        <Button label="Ancho completo" fullWidth onPress={press} />
      </Section>

      <Section title="Iconos">
        <Box row wrap gap={4}>
          {(Object.keys(ICON_PATHS) as IconName[]).map((name) => (
            <Icon key={name} name={name} tone="primary" />
          ))}
        </Box>
      </Section>

      <Section title="Campos">
        <Input label="Correo" value={email} onChangeText={setEmail} placeholder="tu@correo.es" />
        <Input
          label="Contraseña"
          value=""
          onChangeText={() => undefined}
          secureTextEntry
          helper="Mínimo 10 caracteres"
        />
        <Input
          label="Peso (kg)"
          value="7x"
          onChangeText={() => undefined}
          keyboardType="decimal-pad"
          error="Escribe un número, por ejemplo 72,5"
        />
        <Input
          label="Campo desactivado"
          value="No editable"
          onChangeText={() => undefined}
          disabled
        />
        <Input label="Notas" value="" onChangeText={() => undefined} multiline />
      </Section>

      <Section title="Casillas">
        <Checkbox
          label="Acepto los términos"
          description="Una casilla obligatoria, sin marcar de salida"
          checked={accepted}
          onCheckedChange={setAccepted}
        />
        <Checkbox label="Marcada" checked onCheckedChange={() => undefined} />
        <Checkbox label="Desactivada" checked={false} disabled onCheckedChange={() => undefined} />
      </Section>

      <Section title="Opciones (una sola)">
        <Box accessibilityRole="radiogroup" accessibilityLabel="Tema de ejemplo">
          {PREFERENCES.map((option) => (
            <RadioOption
              key={option}
              label={option}
              description="Una opción de un grupo en el que solo se elige una"
              selected={option === preference}
              onSelect={() => setPreference(option)}
            />
          ))}
        </Box>
        <RadioOption label="Desactivada" selected={false} disabled onSelect={() => undefined} />
      </Section>

      <Section title="Secciones de una pantalla">
        <SegmentedControl accessibilityLabel="Secciones de ejemplo">
          {PREFERENCES.map((option) => (
            <Segment
              key={option}
              label={option}
              selected={option === preference}
              onPress={() => setPreference(option)}
            />
          ))}
        </SegmentedControl>
      </Section>

      <Section title="Tarjetas">
        <Card>
          <Text variant="bodyStrong">Tarjeta informativa</Text>
          <Text tone="secondary">No se puede pulsar.</Text>
        </Card>
        <Card
          onPress={press}
          accessibilityLabel="Tarjeta pulsable"
          accessibilityHint="Suma una pulsación"
        >
          <Text variant="bodyStrong">Tarjeta pulsable</Text>
          <Text tone="secondary">Toda la tarjeta es un botón.</Text>
        </Card>
      </Section>

      <Section title="Filas de lista">
        <View style={styles.list}>
          <ListItem
            title="Fila informativa"
            subtitle="Sin acción"
            trailing={<Text numeric>2.150</Text>}
          />
          <ListItem title="Fila pulsable" subtitle="Con subtítulo" onPress={press} />
          <ListItem title="Fila desactivada" disabled onPress={press} />
        </View>
        <ListItem card title="Fila suelta" subtitle="Una tarjeta propia" onPress={press} />
      </Section>

      <Section title="Colores semánticos">
        {Object.entries(theme.color).flatMap(([group, entries]) =>
          Object.entries(entries as Record<string, string>).map(([name, value]) => (
            <View key={`${group}.${name}`} style={styles.swatchRow}>
              <View style={[styles.swatch, { backgroundColor: value }]} />
              <Text variant="caption" numeric>
                {group}.{name} {value}
              </Text>
            </View>
          )),
        )}
      </Section>

      <Section title="Espaciado">
        {Object.entries(theme.space).map(([step, value]) => (
          <View key={step} style={styles.swatchRow}>
            <Text variant="caption" numeric>
              space[{step}] = {value}
            </Text>
            <View style={[styles.spaceBar, { width: value }]} />
          </View>
        ))}
      </Section>
    </Screen>
  );
}
