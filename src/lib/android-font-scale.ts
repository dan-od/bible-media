/**
 * Android's non-linear font scaling, in JavaScript.
 *
 * iOS scales text linearly: a 34pt verse at system text size 2.0 renders at 68pt.
 * Android 14+ does not — it runs text through a lookup curve (the OS
 * `FontScaleConverter`, which React Native's own text uses via
 * `TypedValue.applyDimension`), so larger base sizes grow far less than the
 * nominal font scale. A 34pt verse at font scale 2.0 renders at about 41.5pt
 * (×1.22), not 68pt.
 *
 * `useWindowDimensions().fontScale` reports the nominal scale (2.0), not what
 * Android will actually render. Any layout decision that depends on how large
 * text really is — chiefly whether the reading column's longest word still fits
 * beside the rail (lib/verse-fit) — has to apply this curve, or it collapses the
 * rail on Android for sizes that never grow the text enough to need it.
 *
 * The tables, the interpolation and the between-scale blending are transcribed
 * from AOSP `FontScaleConverterFactory` / `FontScaleConverterImpl`. They are a
 * fixed property of the OS, not of a device, and were checked against a Pixel 9
 * (API 36): 34pt→×1.22, 17pt→×1.71, 28pt→×1.33, 11pt→×2.00 at font scale 2.0,
 * all matching the running app.
 */

/** Every table maps these sp inputs to dp outputs. */
const FROM_SP = [8, 10, 12, 14, 18, 20, 24, 30, 100];

/** The hardcoded curves, keyed by the font scale they apply at (AOSP sLookupTables). */
const TABLES: { scale: number; toDp: number[] }[] = [
  { scale: 1.05, toDp: [8.4, 10.5, 12.6, 14.8, 18.6, 20.6, 24.4, 30, 100] },
  { scale: 1.1, toDp: [8.8, 11, 13.2, 15.6, 19.2, 21.2, 24.8, 30, 100] },
  { scale: 1.15, toDp: [9.2, 11.5, 13.8, 16.4, 19.8, 21.8, 25.2, 30, 100] },
  { scale: 1.2, toDp: [9.6, 12, 14.4, 17.2, 20.4, 22.4, 25.6, 30, 100] },
  { scale: 1.3, toDp: [10.4, 13, 15.6, 18.8, 21.6, 23.6, 26.4, 30, 100] },
  { scale: 1.5, toDp: [12, 15, 18, 22, 24, 26, 28, 30, 100] },
  { scale: 1.8, toDp: [14.4, 18, 21.6, 24.4, 27.6, 30.8, 32.8, 34.8, 100] },
  { scale: 2.0, toDp: [16, 20, 24, 26, 30, 34, 36, 38, 100] },
];

/** Below this font scale Android scales linearly (sMinScaleBeforeCurvesApplied). */
const MIN_NON_LINEAR_SCALE = 1.04;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Piecewise-linear lookup of `sp` in a (fromSp → toDp) table (AOSP lookupAndInterpolate). */
function lookup(sp: number, toDp: number[]): number {
  const exact = FROM_SP.indexOf(sp);
  if (exact >= 0) return toDp[exact];

  let lower = -1;
  for (let i = 0; i < FROM_SP.length; i++) {
    if (FROM_SP[i] < sp) lower = i;
    else break;
  }
  // Past the last point: hold the final slope (every table ends 100→100, so sp unchanged).
  if (lower >= FROM_SP.length - 1) {
    const startSp = FROM_SP[FROM_SP.length - 1];
    const startDp = toDp[toDp.length - 1];
    return startSp === 0 ? 0 : sp * (startDp / startSp);
  }
  // Below the first point: interpolate from (0, 0).
  if (lower === -1) return (sp * toDp[0]) / FROM_SP[0];

  return lerp(toDp[lower], toDp[lower + 1], clamp01((sp - FROM_SP[lower]) / (FROM_SP[lower + 1] - FROM_SP[lower])));
}

/**
 * The dp Android renders for `sp` sp of text at system font scale `fontScale`
 * (AOSP FontScaleConverterFactory.forScale + convertSpToDp).
 */
export function androidSpToDp(sp: number, fontScale: number): number {
  if (fontScale < MIN_NON_LINEAR_SCALE) return sp * fontScale; // linear below the curve

  const exact = TABLES.find((t) => Math.abs(t.scale - fontScale) < 1e-4);
  if (exact) return lookup(sp, exact.toDp);

  // Outside the tabulated range (1.04 ≤ scale < 1.05, or scale > 2.0): linear.
  if (fontScale < TABLES[0].scale || fontScale > TABLES[TABLES.length - 1].scale) return sp * fontScale;

  // Between two tables: blend them at the same sp point.
  let lo = 0;
  while (lo < TABLES.length - 1 && TABLES[lo + 1].scale <= fontScale) lo++;
  const a = TABLES[lo];
  const b = TABLES[lo + 1];
  const t = (fontScale - a.scale) / (b.scale - a.scale);
  return lerp(lookup(sp, a.toDp), lookup(sp, b.toDp), t);
}

/**
 * How much the platform actually enlarges text of `baseSize` at system font
 * scale `fontScale`. iOS (and web) scale linearly; Android runs the curve.
 */
export function appliedFontMultiplier(fontScale: number, baseSize: number, platform: string): number {
  if (platform !== 'android') return fontScale;
  return androidSpToDp(baseSize, fontScale) / baseSize;
}
