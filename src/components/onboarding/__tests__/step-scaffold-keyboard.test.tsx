import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { StepScaffold } from '@/components/onboarding/StepScaffold';

// Zero insets, so the padding under test is just Spacing.four + the lift.
const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

// The sign-in steps pin their actions at the bottom, where the keyboard (raised
// by the first field's autoFocus) would cover Continue / Send code / Not now.
// The bar lifts by however much the keyboard overlaps it (hooks/use-keyboard-overlap,
// tested on its own), so the buttons always sit above the keyboard.
let mockOverlap = 0;
jest.mock('@/hooks/use-keyboard-overlap', () => ({ useKeyboardOverlap: () => mockOverlap }));

async function renderStep() {
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <StepScaffold title="Sign in" actions={<Text>Send code</Text>}>
        <Text>body</Text>
      </StepScaffold>
    </SafeAreaProvider>,
  );
  return StyleSheet.flatten(screen.getByTestId('step-actions').props.style);
}

it('sits at the bottom inset while the keyboard is down', async () => {
  mockOverlap = 0;
  const style = await renderStep();
  // paddingBottom = insets.bottom (0 in tests) + Spacing.four (16) + lift (0).
  expect(style.paddingBottom).toBe(16);
});

it('lifts by the keyboard overlap while the keyboard is up', async () => {
  mockOverlap = 263;
  const style = await renderStep();
  expect(style.paddingBottom).toBe(16 + 263);
});
