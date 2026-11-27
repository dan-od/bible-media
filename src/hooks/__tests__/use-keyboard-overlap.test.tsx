import { act, renderHook } from '@testing-library/react-native';
import type { ComponentRef } from 'react';
import { Keyboard, Platform, type View } from 'react-native';

import { useKeyboardOverlap } from '@/hooks/use-keyboard-overlap';

// Keyboard events are native; collect the hook's listeners and fire them as the OS would.
type Handler = (e: { endCoordinates: { screenY: number; height: number; width: number; screenX: number } }) => void;
let listeners: Record<string, Handler[]> = {};
beforeEach(() => {
  listeners = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, handler: Handler) => {
    (listeners[event] ??= []).push(handler);
    return { remove: () => (listeners[event] = listeners[event].filter((h) => h !== handler)) };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

async function fire(event: string, screenY = 0) {
  await act(async () => {
    for (const h of listeners[event] ?? []) h({ endCoordinates: { screenY, height: 0, width: 0, screenX: 0 } });
  });
}

/** A frame whose window position is known: top `y`, height `height`. */
function frameAt(y: number, height: number) {
  return { current: { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, y, 400, height) } as unknown as ComponentRef<typeof View> };
}

const realOS = Platform.OS;
afterAll(() => {
  Platform.OS = realOS;
});

describe.each(['ios', 'android'] as const)('on %s', (os) => {
  const show = os === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
  const hide = os === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
  beforeEach(() => {
    Platform.OS = os;
  });

  it('is the part of the frame the keyboard covers, measured from where the frame sits', async () => {
    // A feed screen ending at 850 (the tab bar below it); the keyboard's top at 587.
    const frame = frameAt(0, 850);
    const { result } = await renderHook(() => useKeyboardOverlap(frame));
    expect(result.current).toBe(0);
    await fire(show, 587);
    expect(result.current).toBe(263);
  });

  it('is 0 when the keyboard stays below the frame', async () => {
    const frame = frameAt(0, 500);
    const { result } = await renderHook(() => useKeyboardOverlap(frame));
    await fire(show, 587);
    expect(result.current).toBe(0);
  });

  it('goes back to 0 when the keyboard hides', async () => {
    const frame = frameAt(100, 750);
    const { result } = await renderHook(() => useKeyboardOverlap(frame));
    await fire(show, 587);
    expect(result.current).toBe(263);
    await fire(hide);
    expect(result.current).toBe(0);
  });

  it('stops listening when unmounted', async () => {
    const frame = frameAt(0, 850);
    const { unmount } = await renderHook(() => useKeyboardOverlap(frame));
    await unmount();
    expect(listeners[show]).toEqual([]);
    expect(listeners[hide]).toEqual([]);
  });
});
