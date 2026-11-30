import { ANDROID_DEVICES, DEVICES, endRowHeight, feedViewport, passageContentHeight, type Device } from '../../../jest/feed-layout-model';
import { getPassages } from '@/data/verseStore';
import { pageSnapOffsets } from '@/lib/snap';
import { SYSTEM_TEXT_SIZES, verseLayout } from '@/lib/verse-fit';

// Above the breakpoint the actions live on the passage's end row, beside
// "Read …". That only works if the row can be brought fully into view: the
// feed snaps (lib/snap), so there must be a rest offset that shows the whole
// row inside the feed area — below the header and clear of the tab bar — for
// the tallest passage in the library, at every size up to AX5 on the iPhones and
// up to 200% on the measured Android phone.
//
// Heights come from jest/feed-layout-model (real font metrics, FeedCard's
// boxes), since the test renderer does no layout.

const BOTTOM_PADDING = 24; // FeedCard's section padding below the end row

/** Whether, for the tallest passage at this size, some rest offset shows its whole end row. */
function endRowReachable(device: Device, fontScale: number, platform?: string) {
  const layout = verseLayout({ windowWidth: device.width, fontScale, platform });
  const viewport = feedViewport(device, fontScale);
  const passages = getPassages();

  // Each passage at its tallest translation; pages are at least one feed area.
  const content = passages.map((p) =>
    Math.max(...Object.values(p.text).map((t) => (t ? passageContentHeight(layout, p, t, fontScale) : 0))),
  );
  const heights = content.map((h) => Math.max(h, viewport));
  const tallest = content.indexOf(Math.max(...content));
  const passage = passages[tallest];

  const pageTop = heights.slice(0, tallest).reduce((a, b) => a + b, 0);
  // A page shorter than the feed area centres its content.
  const contentBottom = pageTop + heights[tallest] - (heights[tallest] - content[tallest]) / 2;
  const rowBottom = contentBottom - BOTTOM_PADDING;
  const rowTop = rowBottom - endRowHeight(layout, passage, fontScale);

  const offsets = pageSnapOffsets(heights, viewport);
  const rest = offsets.find((o) => o <= rowTop && rowBottom <= o + viewport);
  return {
    passage: passage.reference,
    viewport: Math.round(viewport),
    row: [Math.round(rowTop - pageTop), Math.round(rowBottom - pageTop)],
    restsWithRowInView: rest !== undefined,
  };
}

describe.each([390, 375] as const)('on a %spt phone', (width) => {
  const device = DEVICES[width];
  const collapsedSizes = SYSTEM_TEXT_SIZES.filter((s) => verseLayout({ windowWidth: width, fontScale: s.scale }).collapsed);

  it('has sizes above the breakpoint to check', () => {
    expect(collapsedSizes.map((s) => s.name)).toContain('iOS AX5');
  });

  it.each(collapsedSizes.map((s) => [s.name, s.scale] as const))(
    'can rest with the end row fully in view for the tallest passage at %s',
    (_name, fontScale) => {
      expect(endRowReachable(device, fontScale)).toEqual(expect.objectContaining({ restsWithRowInView: true }));
    },
  );
});

// Android: the measured Pixel 9 geometry, using Android's own non-linear text
// scaling (lib/android-font-scale). Because that enlarges the verse far less
// than iOS, the rail stays up to 200% at a normal width — there is no end row to
// reach there. It collapses only at the narrowest display size (320dp), from
// 180% up; the end row must be reachable for those.
const ANDROID_SIZES = SYSTEM_TEXT_SIZES.filter((s) => s.name.startsWith('Android'));
describe.each(ANDROID_DEVICES.map((d) => [d.name, d] as const))('on a %s', (_name, device) => {
  const collapsedSizes = ANDROID_SIZES.filter(
    (s) => verseLayout({ windowWidth: device.width, fontScale: s.scale, platform: 'android' }).collapsed,
  );
  const narrow = device.width <= 360; // only the largest display size narrows the window this far

  it('keeps the rail up to 200% at a normal width, and collapses only on the narrowest display', () => {
    if (narrow) expect(collapsedSizes.map((s) => s.name)).toContain('Android 200%');
    else expect(collapsedSizes).toEqual([]);
  });

  // Only the narrow (largest-display) devices collapse, so only they have an end row to reach.
  if (collapsedSizes.length) {
    it.each(collapsedSizes.map((s) => [s.name, s.scale] as const))(
      'can rest with the end row fully in view for the tallest passage at %s',
      (_name2, fontScale) => {
        expect(endRowReachable(device, fontScale, 'android')).toEqual(
          expect.objectContaining({ restsWithRowInView: true }),
        );
      },
    );
  }
});
