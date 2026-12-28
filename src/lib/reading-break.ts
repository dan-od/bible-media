/**
 * How the reading surface's line breaking sees a verse — the unbreakable runs a
 * long word is sized to fit (lib/reading-fit, the `chapter` metric).
 *
 * The feed (data/scripture-words.ts) breaks only at spaces: its curated text is
 * hand-checked, and a word too wide for its line is rewritten, never left to
 * wrap mid-word. The reading surface shows the whole Bible, whose BSB em-dash
 * compounds — "Gederothaim)—fourteen", "mountains—mountains" — would, as single
 * space-delimited runs, force the body far smaller than the chapter needs. The
 * renderer does not treat them as one run: it breaks AFTER an em dash, so the
 * dash stays on the line and the next word wraps. The reading metric sizes to
 * those fragments.
 *
 * It breaks at the EM DASH (U+2014) only, not at a hyphen-minus — because the
 * two renderers disagree about the hyphen and agree about the em dash, and the
 * metric must be safe on both:
 *
 *   - iOS (Core Text) breaks after a hyphen-minus AND an em dash.
 *   - Android (Minikin) breaks after an em dash, but NOT after a hyphen-minus:
 *     at the largest accessibility size it wraps "Maher-shalal-hash-baz."
 *     mid-letter ("Maher-shala" | "l-hash-baz.") rather than at a hyphen, under
 *     every textBreakStrategy. Verified on a Pixel 9 (API 36) at AX5.
 *
 * So a hyphen-minus is NOT a break here: sizing a chapter as if "Maher-" could
 * leave its line would let the body grow past what Android can wrap, and Android
 * would then break the name mid-letter — the one thing the reading surface must
 * never do. Hyphenated names (Isaiah 8, the Pochereth/Chephar place-lists) stay
 * whole runs, and the chapters carrying them get the smaller type that keeps
 * them unbroken on both platforms. An em dash is a break: verified to wrap on
 * iOS and Android at the real column and size (Joshua 15, "Gederothaim)—").
 *
 * (En dash, U+2013, is left out for now: it drives at most one chapter's widest
 * run, and it is not yet device-verified. Add it here once it is, if it helps.)
 *
 * This runs at build time only (data/__tests__/reading-metrics.db.test), never
 * in the app, so it is measured once into the database and never shipped.
 */

/** A break opportunity after an em dash (besides spaces); hyphen-minus is NOT one. */
const BREAK_AFTER_EM_DASH = /(?<=—)/;

/** The unbreakable runs of a reading verse: split on whitespace and after em dashes. */
export function readingBreakUnits(text: string): string[] {
  return text
    .split(/\s+/)
    .flatMap((run) => run.split(BREAK_AFTER_EM_DASH))
    .filter(Boolean);
}
