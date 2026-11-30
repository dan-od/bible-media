import { loadFont } from '../../../jest/font-metrics';
import { tabLabelsFit, WIDEST_TAB_LABEL_EM, TAB_LABEL_FONT_SIZE } from '@/lib/tab-fit';

// The five tab labels. "Messages" is the widest; the committed em is measured
// here from the embedded medium sans, so a renamed tab shows up as a failure.
const TAB_LABELS = ['Feed', 'Search', 'Groups', 'Messages', 'You'];

describe('the stored widest-label width', () => {
  it('matches the widest tab label in the medium sans', () => {
    const medium = loadFont('sansMedium');
    const widest = Math.max(...TAB_LABELS.map((l) => medium.width(l)));
    const ceil4 = (n: number) => Math.ceil(n * 10000) / 10000;
    expect(WIDEST_TAB_LABEL_EM).toBe(ceil4(widest));
    // It is indeed "Messages", not something shorter.
    expect(TAB_LABELS.reduce((a, b) => (medium.width(a) >= medium.width(b) ? a : b))).toBe('Messages');
  });
});

describe('iOS keeps its labels — they do not font-scale (allowFontScaling=false)', () => {
  it.each([1, 1.5, 2.0, 3.571])('shows labels on a 390pt iPhone at scale %s', (fontScale) => {
    expect(tabLabelsFit({ windowWidth: 390, fontScale, platform: 'ios' })).toBe(true);
  });
  it('shows labels even on the narrow iPhone SE at the largest size', () => {
    expect(tabLabelsFit({ windowWidth: 375, fontScale: 3.571, platform: 'ios' })).toBe(true);
  });
});

describe('Android drops to icons once the widest label no longer fits its item', () => {
  it('keeps labels at the default and modest sizes', () => {
    expect(tabLabelsFit({ windowWidth: 411.4, fontScale: 1, platform: 'android' })).toBe(true);
    expect(tabLabelsFit({ windowWidth: 411.4, fontScale: 1.3, platform: 'android' })).toBe(true);
  });

  it('drops labels at 150% on a normal-width phone, and stays dropped above it', () => {
    expect(tabLabelsFit({ windowWidth: 411.4, fontScale: 1.3, platform: 'android' })).toBe(true);
    expect(tabLabelsFit({ windowWidth: 411.4, fontScale: 1.5, platform: 'android' })).toBe(false);
    expect(tabLabelsFit({ windowWidth: 411.4, fontScale: 1.8, platform: 'android' })).toBe(false);
    expect(tabLabelsFit({ windowWidth: 411.4, fontScale: 2.0, platform: 'android' })).toBe(false);
  });

  it('drops labels sooner on the narrowest display size (320dp)', () => {
    expect(tabLabelsFit({ windowWidth: 320, fontScale: 1, platform: 'android' })).toBe(true);
    expect(tabLabelsFit({ windowWidth: 320, fontScale: 1.15, platform: 'android' })).toBe(false);
  });

  it('is measured from the label and the item, not a chosen size', () => {
    // A narrower bar (hence narrower items) drops labels at a smaller font scale.
    const wide = [1.3, 1.5, 1.8, 2.0].find((s) => !tabLabelsFit({ windowWidth: 411.4, fontScale: s, platform: 'android' }));
    const narrow = [1.15, 1.3, 1.5, 1.8].find((s) => !tabLabelsFit({ windowWidth: 320, fontScale: s, platform: 'android' }));
    expect(narrow!).toBeLessThan(wide!);
  });
});

it('keeps labels while the window is unmeasured (width 0)', () => {
  expect(tabLabelsFit({ windowWidth: 0, fontScale: 2.0, platform: 'android' })).toBe(true);
});

it('exposes the label font size the layout sets', () => {
  expect(TAB_LABEL_FONT_SIZE).toBe(11);
});
