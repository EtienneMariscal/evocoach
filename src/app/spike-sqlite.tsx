// SPIKE T0.13 - ruta DESECHABLE, no se fusiona. Se abre por enlace profundo:
// evocoach-development://spike-sqlite?mode=full|reopen|keyloss
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { runSpike, type SpikeMode } from '../core/offline/spike/spike-runner';

export default function SpikeSqlite() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [lines, setLines] = useState<string[]>([]);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const selected: SpikeMode = mode === 'reopen' || mode === 'keyloss' ? mode : 'full';
    const add = (line: string): void => {
      // eslint-disable-next-line no-console -- spike desechable: los resultados se leen con logcat
      console.log(`SPIKE ${line}`);
      setLines((previous) => [...previous, line]);
    };
    add(`START ${selected}`);
    runSpike(selected, add)
      .then(() => add('DONE'))
      .catch((e: unknown) => add(`FATAL ${e instanceof Error ? e.message : String(e)}`));
  }, [mode]);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text selectable>{lines.join('\n\n')}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingTop: 48 },
});
