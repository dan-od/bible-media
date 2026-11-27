import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * Android's back (the button or the edge gesture) runs `onBack` instead of
 * navigating, while this screen is focused and `enabled` holds. iOS and web have no
 * system back, so this does nothing there.
 *
 * Only the focused screen listens: a sheet left open on the feed must not swallow
 * back pressed on another tab.
 */
export function useBackPress(onBack: () => void, enabled = true): void {
  const handler = useRef(onBack);
  useEffect(() => {
    handler.current = onBack;
  });
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        handler.current();
        return true;
      });
      return () => sub.remove();
    }, [enabled]),
  );
}
