/**
 * Web stub for the Bible database. Full-Bible reading and full-text search are
 * native-only (see use-bible-db.tsx for why), so on web the provider is a
 * pass-through and `useBibleDb()` returns null; callers show the curated feed
 * and theme search, which do not need the database.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import type { ReactNode } from 'react';

export const BIBLE_DB_AVAILABLE = false;

export function BibleDbProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function useBibleDb(): SQLiteDatabase | null {
  return null;
}
