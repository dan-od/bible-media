/**
 * The search tab's full-text data source. Headless: it opens its own lazy
 * connection to the bundled database (BibleFtsProvider — off the launch path,
 * mounted only once the reader runs a text search), runs the FTS query against
 * the reader's translation, drops hits the curated theme results already show,
 * and reports the rest up through `onHits`. It renders nothing; the search
 * screen owns the layout, so theme results stay synchronous and the full-text
 * section simply appends when this resolves.
 *
 * On web BibleFtsProvider is a pass-through and useBibleDb() is null, so the
 * runner reports no hits and the full-text section never appears.
 */
import { useEffect } from 'react';

import { ftsSearch, type FtsHit } from '@/data/bible-db';
import { BibleFtsProvider, useBibleDb } from '@/data/use-bible-db';

/** How many raw hits to pull, and how many to keep after de-duping. */
const FETCH = 40;
const KEEP = 15;
/** Debounce so a fast typist doesn't fire a query per keystroke. */
const DEBOUNCE_MS = 200;

export interface FtsSourceProps {
  /** The text to search. Empty (a reference, a crisis query, a blank field) → no hits. */
  query: string;
  /** The translation to search within (the reader's current one). */
  translation: string;
  /** "book|chapter|verse" coordinates already shown as curated results, to skip. */
  exclude: Set<string>;
  /** null = searching; an array = the resolved hits (possibly empty). */
  onHits: (hits: FtsHit[] | null) => void;
}

function Runner({ query, translation, exclude, onHits }: FtsSourceProps) {
  const db = useBibleDb();

  useEffect(() => {
    // Nothing to search (empty query, or web with no database): report empty.
    if (!db || query.trim() === '') {
      onHits([]);
      return;
    }
    let active = true;
    onHits(null); // show "searching" until this resolves
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const raw = await ftsSearch(db, translation, query, FETCH);
          if (!active) return;
          const rows = raw.filter((h) => !exclude.has(`${h.book}|${h.chapter}|${h.verse}`)).slice(0, KEEP);
          onHits(rows);
        } catch {
          if (active) onHits([]); // a search must never break the screen
        }
      })();
    }, DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [db, query, translation, exclude, onHits]);

  return null;
}

export function FtsSource(props: FtsSourceProps) {
  // The provider opens the connection lazily (Suspense fallback is null — the
  // screen shows its own "searching" line from the null hits state).
  return (
    <BibleFtsProvider fallback={null}>
      <Runner {...props} />
    </BibleFtsProvider>
  );
}
