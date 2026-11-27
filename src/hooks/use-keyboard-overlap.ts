import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, View } from 'react-native';

/**
 * How far the on-screen keyboard covers the bottom of `frame`, in points (0 when
 * it's down). Neither platform moves an overlay out of the keyboard's way: iOS lays
 * the keyboard over the app, and Android's edge-to-edge window no longer shrinks
 * for it. So anything pinned to the bottom (a sheet's field and its Save button)
 * is lifted by this much.
 *
 * Measured from where the frame actually sits, so a tab bar below it is counted.
 */
export function useKeyboardOverlap(frame: RefObject<ComponentRef<typeof View> | null>): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    // iOS announces the keyboard before it animates; Android only once it's up.
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      frame.current?.measureInWindow((_x, y, _w, height) => setOverlap(Math.max(0, y + height - top)));
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [frame]);
  return overlap;
}
