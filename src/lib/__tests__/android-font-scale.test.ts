import { androidSpToDp, appliedFontMultiplier } from '@/lib/android-font-scale';

// Android 14+ scales large text far less than the nominal font scale. These
// expectations are the AOSP FontScaleConverter curve, cross-checked against a
// Pixel 9 (API 36) running the app: the multipliers below match what was
// measured on the device.

describe('the AOSP curve, as measured on the Pixel', () => {
  // [baseSize, fontScale, rendered dp, device-measured multiplier]
  it.each([
    [34, 2.0, 41.54, 1.22], // verse
    [17, 2.0, 29.0, 1.71], // lead-in
    [28, 2.0, 37.33, 1.33], // step title
    [11, 2.0, 22.0, 2.0], // sans caption — small text still scales fully
    [34, 1.8, 38.52, 1.13],
    [34, 1.15, 34.0, 1.0], // the verse does not grow at all at 115%
    [17, 1.5, 23.5, 1.38],
  ])('%ssp at font scale %s renders ~%sdp (×%s on device)', (sp, scale, dp, deviceMult) => {
    expect(androidSpToDp(sp, scale)).toBeCloseTo(dp, 1);
    expect(androidSpToDp(sp, scale) / sp).toBeCloseTo(deviceMult, 1);
  });
});

describe('the curve shape', () => {
  it('scales linearly below the curve threshold (font scale < 1.04)', () => {
    expect(androidSpToDp(34, 1.0)).toBeCloseTo(34, 5);
    expect(androidSpToDp(34, 0.85)).toBeCloseTo(34 * 0.85, 5);
  });

  it('holds small text near-linear while shrinking the growth of large text', () => {
    // At 200% a caption nearly doubles but the verse barely moves.
    expect(androidSpToDp(11, 2.0) / 11).toBeCloseTo(2.0, 1);
    expect(androidSpToDp(34, 2.0) / 34).toBeLessThan(1.3);
  });

  it('interpolates between two tabulated scales', () => {
    // 1.4 is not a table; it blends 1.3 and 1.5. At 20sp the two differ, so the
    // blend lands strictly between them.
    const at13 = androidSpToDp(20, 1.3);
    const at15 = androidSpToDp(20, 1.5);
    const at14 = androidSpToDp(20, 1.4);
    expect(at13).not.toBeCloseTo(at15, 5);
    expect(at14).toBeGreaterThan(Math.min(at13, at15));
    expect(at14).toBeLessThan(Math.max(at13, at15));
  });

  it('never renders large text smaller as the scale rises (monotonic)', () => {
    let prev = 0;
    for (const s of [1.0, 1.15, 1.3, 1.5, 1.8, 2.0]) {
      const dp = androidSpToDp(34, s);
      expect(dp).toBeGreaterThanOrEqual(prev);
      prev = dp;
    }
  });
});

describe('appliedFontMultiplier', () => {
  it('is linear on iOS and web — the platforms that scale linearly', () => {
    expect(appliedFontMultiplier(2.0, 34, 'ios')).toBe(2.0);
    expect(appliedFontMultiplier(1.5, 17, 'web')).toBe(1.5);
  });

  it('runs the curve on Android, so the same scale enlarges the verse far less', () => {
    expect(appliedFontMultiplier(2.0, 34, 'android')).toBeCloseTo(1.22, 1);
    // The point of the fix: Android's applied multiplier is well below iOS's.
    expect(appliedFontMultiplier(2.0, 34, 'android')).toBeLessThan(appliedFontMultiplier(2.0, 34, 'ios'));
  });
});
