/**
 * The reading surface's own navigator. The bundled Bible database is opened here
 * (BibleDbProvider), so it is loaded only once the reader enters reading, not on
 * the launch path. On web the provider is a pass-through and the screens show a
 * plain "reading is in the app" message instead (full-Bible reading and FTS are
 * native-only).
 */
import { Stack } from 'expo-router';

import { BibleDbProvider } from '@/data/use-bible-db';

export default function ReadLayout() {
  return (
    <BibleDbProvider>
      {/* Reading allows landscape (the rest of the app is portrait-locked in the
          root navigator): rotating nearly doubles the column, which is the only
          thing that lifts the few chapters held below the AX5 floor by an
          unbreakable Hebrew compound name (see lib/reading-break, reading-fit). */}
      <Stack screenOptions={{ headerShown: false, orientation: 'all' }} />
    </BibleDbProvider>
  );
}
