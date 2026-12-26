import { Children, Fragment, type ReactNode } from 'react';
import { View } from 'react-native';

import { Box } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

/** Unas pocas filas (`ListItem`) en un recuadro, con una línea entre cada dos. No se virtualiza. */
export function RowList({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <Box bordered radius="lg" background="surface" style={styles.list}>
      {Children.map(children, (row, index) => (
        <Fragment>
          {index === 0 ? null : <View style={styles.separator} />}
          {row}
        </Fragment>
      ))}
    </Box>
  );
}
