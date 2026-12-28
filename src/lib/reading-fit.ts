/**
 * How large a reading chapter is set, and how wide its column is, at any screen
 * width and system text size — the reading-surface counterpart to lib/verse-fit.
 *
 * The feed sizes its single verse from the curated library's widest word. The
 * reading surface shows arbitrary full-Bible chapters, so it sizes EACH CHAPTER
 * from that chapter's own widest unbreakable run, measured at build time into
 * the bundled database (the `chapter` table; see data/bible-db chapterMetric and
 * data/__tests__/reading-metrics.db.test.ts). A single corpus-wide ceiling would
 * let one eighteen-letter name in Isaiah shrink the type in Genesis; per chapter,
 * each gets the largest type its own content allows.
 *
 * Same invariants as the feed: Scripture never breaks mid-word, nothing sets
 * allowFontScaling=false, no fixed heights. The body grows linearly with the
 * system text size until the chapter's widest word just fits the column, then
 * holds (the ceiling). Reading is full-width — there is no rail — so the column
 * is simply the page minus its padding, capped at the reading measure.
 */
import { Platform } from 'react-native';

import { ReadingColumnEm, RootFontSize, Spacing } from '@/constants/theme';
import { appliedFontMultiplier } from '@/lib/android-font-scale';
import { ceilingFor, maxMultiplierFor } from '@/lib/verse-fit';

/** Reading-body size at the default text size, in the text serif. */
export const READING_FONT_SIZE = 19;
/** Page padding at ordinary text sizes (matches the feed's page padding). */
export const READING_PADDING_DEFAULT = Spacing.five; // 24
/** Page padding at the largest accessibility size. */
export const READING_PADDING_MIN = Spacing.three; // 12

// The padding narrows across the accessibility range. At those sizes the margin
// is the least valuable space on screen, and giving ~12pt of it back to the
// column (about 7% more width on a 390pt phone) lifts every chapter's ceiling —
// the body reaches a larger size before its widest run fills the line. Below
// the accessibility threshold the margin is unchanged. Scales are iOS content
// size categories (see SYSTEM_TEXT_SIZES): AX1 = 1.786 is where iOS jumps to
// accessibility sizes, AX5 = 3.571 is the largest.
const ACCESSIBILITY_SCALE = 1.786;
const AX5_SCALE = 3.571;

/** Horizontal page padding at a given text size: 24pt, easing to 12pt by AX5. */
export function readingPadding(fontScale: number): number {
  const t = Math.min(1, Math.max(0, (fontScale - ACCESSIBILITY_SCALE) / (AX5_SCALE - ACCESSIBILITY_SCALE)));
  return READING_PADDING_DEFAULT + t * (READING_PADDING_MIN - READING_PADDING_DEFAULT);
}

/** The reading column width in points: page minus padding, capped at the measure. */
export function readingColumn(windowWidth: number, fontScale: number): number {
  return Math.min(
    Math.max(0, windowWidth - 2 * readingPadding(fontScale)),
    ReadingColumnEm * RootFontSize * fontScale,
  );
}

/** The largest body size, in points, at which a chapter's widest run still fits. */
export function readingCeiling(windowWidth: number, fontScale: number, widestEm: number): number {
  return ceilingFor(readingColumn(windowWidth, fontScale), widestEm);
}

export interface ReadingLayout {
  /** Width of the reading column, in points. */
  textWidth: number;
  /** The rendered body font size, in points. */
  verseSize: number;
  /** `maxFontSizeMultiplier` that holds the body at its ceiling (React Native reads ≥ 1). */
  verseMaxMultiplier: number;
}

/**
 * The body size and column for one chapter, given its widest run (`widestEm`,
 * from the chapter metric). The body scales with the system text size — on the
 * curve the platform actually renders (Android scales large text far less than
 * the nominal factor; see lib/android-font-scale) — capped at the ceiling at
 * which that chapter's widest run still fits the column, so no word breaks.
 */
export function readingLayout({
  windowWidth,
  fontScale,
  widestEm,
  platform = Platform.OS,
}: {
  windowWidth: number;
  fontScale: number;
  widestEm: number;
  platform?: string;
}): ReadingLayout {
  const textWidth = readingColumn(windowWidth, fontScale);
  const ceiling = ceilingFor(textWidth, widestEm);
  const verseMaxMultiplier = maxMultiplierFor(ceiling, READING_FONT_SIZE);
  const verseSize =
    READING_FONT_SIZE *
    Math.min(appliedFontMultiplier(fontScale, READING_FONT_SIZE, platform), verseMaxMultiplier);
  return { textWidth, verseSize, verseMaxMultiplier };
}
