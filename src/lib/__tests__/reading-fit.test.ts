import { READING_FONT_SIZE, readingCeiling, readingLayout, readingPadding } from '@/lib/reading-fit';
import { SYSTEM_TEXT_SIZES } from '@/lib/verse-fit';

// The reading body grows with the system text size until the chapter's widest
// run just fits the column, then holds — the same rule as the feed verse, but
// the widest word is per chapter (from the `chapter` metric), not a corpus-wide
// constant. The ems used here stand for real measured chapters, in the reading
// serif: 4.306 = Psalm 117 ("endureth"), 5.484 = Genesis 1 ("abundantly,"),
// 11.258 = Isaiah 8 ("Maher-shalal-hash-baz.") — the widest run in the whole
// KJV and of all three translations. Reading breaks at em dashes but not hyphens
// (lib/reading-break: Android won't wrap a hyphen), so this hyphenated name is
// one unbreakable run and the chapter carrying it gets the smallest type.
const PS117 = 4.306;
const GEN1 = 5.484;
const WIDEST = 11.258;
const PHONES = [390, 375] as const;

describe('reading-fit', () => {
  it('holds the body at the default size when the text size is default', () => {
    expect(readingLayout({ windowWidth: 390, fontScale: 1, widestEm: GEN1 }).verseSize).toBe(READING_FONT_SIZE);
  });

  it('grows linearly with the system size until the chapter ceiling', () => {
    for (const { scale } of SYSTEM_TEXT_SIZES) {
      const layout = readingLayout({ windowWidth: 390, fontScale: scale, widestEm: GEN1, platform: 'ios' });
      const linear = READING_FONT_SIZE * scale;
      const ceiling = readingCeiling(390, scale, GEN1);
      expect(layout.verseSize).toBeCloseTo(Math.min(linear, ceiling), 5);
    }
  });

  it('rises with the screen width', () => {
    expect(readingCeiling(768, 3.571, WIDEST)).toBeGreaterThan(readingCeiling(390, 3.571, WIDEST));
    expect(readingCeiling(390, 3.571, WIDEST)).toBeGreaterThan(readingCeiling(375, 3.571, WIDEST));
  });

  it('sizes each chapter by its own widest word, not a corpus-wide ceiling', () => {
    // At the largest accessibility size, a chapter of short words reaches a
    // larger body size than one carrying a long name — the whole point of the
    // per-chapter metric.
    const narrow = readingLayout({ windowWidth: 390, fontScale: 3.571, widestEm: PS117, platform: 'ios' });
    const wide = readingLayout({ windowWidth: 390, fontScale: 3.571, widestEm: WIDEST, platform: 'ios' });
    expect(narrow.verseSize).toBeGreaterThan(wide.verseSize);
  });

  it('gives margin back to the column at the accessibility sizes', () => {
    // Below the accessibility threshold the padding is unchanged; at AX5 it has
    // eased to the 12pt minimum, so the column — and every chapter's ceiling —
    // is wider than it would be at the fixed 24pt margin.
    expect(readingPadding(1)).toBe(24);
    expect(readingPadding(1.5)).toBe(24);
    expect(readingPadding(3.571)).toBeCloseTo(12, 5);
    expect(readingPadding(2.643)).toBeGreaterThan(12);
    expect(readingPadding(2.643)).toBeLessThan(24);
    // The lift is real: at AX5 the widest chapter's ceiling is higher than it
    // would be at the fixed 24pt margin (the old 342pt column on a 390pt phone).
    const fixedMargin = (390 - 2 * 24) / (WIDEST * 1.02);
    expect(readingCeiling(390, 3.571, WIDEST)).toBeGreaterThan(fixedMargin);
  });

  it('never lets a chapter’s widest run overflow its column, even the Bible’s widest', () => {
    for (const windowWidth of PHONES) {
      for (const { scale } of SYSTEM_TEXT_SIZES) {
        for (const platform of ['ios', 'android'] as const) {
          const layout = readingLayout({ windowWidth, fontScale: scale, widestEm: WIDEST, platform });
          expect(WIDEST * layout.verseSize).toBeLessThanOrEqual(layout.textWidth + 0.001);
        }
      }
    }
  });
});
