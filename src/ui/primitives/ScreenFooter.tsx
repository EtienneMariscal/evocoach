import type { ReactNode } from 'react';
import { View } from 'react-native';

import { createStyles } from '../theme';

const useStyles = createStyles((theme) => ({
  bar: {
    borderTopWidth: theme.borderWidth.default,
    borderTopColor: theme.color.border.subtle,
    backgroundColor: theme.color.bg.canvas,
  },
  content: {
    flexDirection: 'row',
    gap: theme.space[2],
    width: '100%',
    maxWidth: theme.size.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: theme.density.pro.margin,
    paddingVertical: theme.space[2],
  },
}));

/** Los botones fijos bajo el contenido de una pantalla (`<Screen footer>`), uno al lado del otro. No crecen con la letra: van con `oneLine`. */
export function ScreenFooter({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.bar}>
      <View style={styles.content}>{children}</View>
    </View>
  );
}
