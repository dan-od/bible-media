import { router, Stack, type Href } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useState } from 'react';
import { BackHandler, Text } from 'react-native';

import { useBackPress } from '@/hooks/use-back-press';

// Jest runs the iOS build of BackHandler, which never fires. Collect every listener
// registered (the navigator's own included) and press back by calling them newest
// first, stopping at the first that handles it, as Android does.
type Listener = Parameters<typeof BackHandler.addEventListener>[1];
const backEvent = {} as Parameters<Listener>[0];
let listeners: Listener[] = [];
beforeEach(() => {
  listeners = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    listeners.push(handler);
    return { remove: () => (listeners = listeners.filter((l) => l !== handler)) };
  });
});
afterEach(() => jest.restoreAllMocks());

async function pressBack() {
  await act(async () => {
    for (const l of [...listeners].reverse()) if (l(backEvent)) return;
  });
}

const onBack = jest.fn();
let enabled = true;
beforeEach(() => {
  onBack.mockClear();
  enabled = true;
});

function Holder() {
  useBackPress(onBack, enabled);
  return <Text>holder</Text>;
}

/** Its handler changes with state, as a screen's does (busy, typed text). */
function Changing() {
  const [step, setStep] = useState(1);
  useBackPress(() => onBack(step));
  return <Text onPress={() => setStep((n) => n + 1)}>step {step}</Text>;
}

const routes = {
  _layout: () => <Stack />,
  index: () => <Text>home</Text>,
  holder: Holder,
  changing: Changing,
  other: () => <Text>other</Text>,
};

async function openHolder() {
  const r = await renderRouter(routes, { initialUrl: '/' });
  await act(async () => router.push('/holder' as Href));
  expect(r.getPathname()).toBe('/holder');
  return r;
}

it('runs the handler instead of going back while the screen is focused', async () => {
  const r = await openHolder();
  await pressBack();
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(r.getPathname()).toBe('/holder');
});

it('lets back through to the navigator when not enabled', async () => {
  enabled = false;
  const r = await openHolder();
  await pressBack();
  expect(onBack).not.toHaveBeenCalled();
  expect(r.getPathname()).toBe('/');
});

it('stops listening when another screen takes focus', async () => {
  const r = await openHolder();
  await act(async () => router.push('/other' as Href));
  expect(r.getPathname()).toBe('/other');
  await pressBack();
  expect(onBack).not.toHaveBeenCalled();
  expect(r.getPathname()).toBe('/holder');
});

it('runs the handler from the latest render', async () => {
  await renderRouter(routes, { initialUrl: '/' });
  await act(async () => router.push('/changing' as Href));
  await act(async () => fireEvent.press(screen.getByText('step 1')));
  expect(screen.getByText('step 2')).toBeTruthy();
  await pressBack();
  expect(onBack).toHaveBeenCalledWith(2);
});
