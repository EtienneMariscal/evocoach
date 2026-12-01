import { Text, View } from 'react-native';

import { createStyles } from '@/ui/theme';

const useStyles = createStyles((theme) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.color.bg.canvas,
  },
  title: {
    ...theme.typography.title,
    color: theme.color.text.primary,
  },
}));

// Pantalla provisional de M0. Se sustituye en T2.8 (navegacion por rol);
// los textos pasan a i18n en T2.3.
export default function Index() {
  const styles = useStyles();
  return (
    <View style={styles.container}>
      {/* eslint-disable-next-line i18next/no-literal-string -- placeholder hasta T2.3 */}
      <Text style={styles.title}>evocoach</Text>
    </View>
  );
}
