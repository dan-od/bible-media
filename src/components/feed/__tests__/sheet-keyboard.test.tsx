import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { NoteSheet } from '@/components/feed/NoteSheet';
import { sheetLayout } from '@/lib/sheet-fit';

// The sheet's own space ends where the keyboard begins (hooks/use-keyboard-overlap,
// tested on its own), and the sheet panel lives inside that space, so its bottom
// edge and its 88% cap both sit above the keyboard.
let mockOverlap = 0;
jest.mock('@/hooks/use-keyboard-overlap', () => ({ useKeyboardOverlap: () => mockOverlap }));

async function openNote() {
  await render(
    <NoteSheet
      reference="Psalm 31:24"
      verseText="Be of good courage"
      layout={sheetLayout({ windowWidth: 411, fontScale: 1 })}
      initialBody=""
      initialVisibility="private"
      onSave={() => {}}
      onClose={() => {}}
    />,
  );
  const space = screen.getByTestId('sheet-space');
  return { space: StyleSheet.flatten(space.props.style), holdsSheet: within(space).queryByTestId('sheet-title') !== null };
}

it('fills the screen while the keyboard is down', async () => {
  mockOverlap = 0;
  const { space, holdsSheet } = await openNote();
  expect(space).toEqual(expect.objectContaining({ position: 'absolute', top: 0, bottom: 0 }));
  expect(holdsSheet).toBe(true);
});

it('ends at the keyboard while it is up, with the sheet inside it', async () => {
  mockOverlap = 263;
  const { space, holdsSheet } = await openNote();
  expect(space).toEqual(expect.objectContaining({ position: 'absolute', top: 0, bottom: 263 }));
  expect(holdsSheet).toBe(true);
});
