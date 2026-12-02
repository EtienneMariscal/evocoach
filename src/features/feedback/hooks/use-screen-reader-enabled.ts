import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** `true` mientras hay un lector de pantalla activo (TalkBack): se sigue en vivo, igual que «reducir movimiento» en el tema. */
export function useScreenReaderEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((value) => {
      if (active) {
        setEnabled(value);
      }
    });
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}
