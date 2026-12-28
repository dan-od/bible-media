/**
 * Native access to the bundled Bible database. The prebuilt asset
 * (assets/bible.db) is opened through expo-sqlite's documented SQLiteProvider
 * + assetSource pattern; children reach the handle with `useBibleDb()` and run
 * the queries in src/data/bible-db.ts against it.
 *
 * Web has its own stub (use-bible-db.web.tsx): SDK 58's web SQLite ships no
 * FTS, and a bundled DB on web needs a custom wasm build plus COEP/COOP headers,
 * so full-Bible reading and full-text search are native-only. On web `useBibleDb`
 * returns null and callers fall back to the curated surfaces.
 */
import { SQLiteProvider, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { Suspense, type ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';

import { Screen } from '@/components/themed';
import { useTheme } from '@/hooks/use-theme';

/** True where the full-Bible database is available (native). */
export const BIBLE_DB_AVAILABLE = true;

/** The on-disk name the asset is copied to on first launch. */
const DATABASE_NAME = 'bible.db';

/** Shown only on the first entry to reading, while the bundled asset opens. */
function Opening() {
  const { colors } = useTheme();
  return (
    <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={colors.textSecondary} />
    </Screen>
  );
}

/**
 * Opens the bundled Bible database lazily (SDK 58's SQLiteProvider + assetSource
 * + Suspense), so the asset is copied and opened only when the reader first
 * enters the reading surface — never on the launch path. Mounted by the reading
 * route's layout; web has its own pass-through stub (use-bible-db.web.tsx).
 */
export function BibleDbProvider({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Opening />}>
      <SQLiteProvider
        databaseName={DATABASE_NAME}
        assetSource={{ assetId: require('../../assets/bible.db') }}
        useSuspense>
        {children}
      </SQLiteProvider>
    </Suspense>
  );
}

/**
 * A second, independent connection to the bundled database for the search tab's
 * full-text search. It is opened lazily — the search screen only mounts this
 * once the reader runs a text search — so, like the reading provider, it never
 * touches the launch path. `useNewConnection` keeps its lifecycle separate from
 * the reading provider's handle on the same file, so navigating out of reading
 * can't close the connection search is using. `fallback` renders while it opens;
 * search passes null, since it shows its own "searching" line instead.
 */
export function BibleFtsProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  return (
    <Suspense fallback={fallback}>
      <SQLiteProvider
        databaseName={DATABASE_NAME}
        assetSource={{ assetId: require('../../assets/bible.db') }}
        options={{ useNewConnection: true }}
        useSuspense>
        {children}
      </SQLiteProvider>
    </Suspense>
  );
}

/** The open database, or null on platforms without it (never null on native). */
export function useBibleDb(): SQLiteDatabase | null {
  return useSQLiteContext();
}
