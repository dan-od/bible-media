/**
 * Whether the bottom tab bar can show its labels, or should drop to icons only.
 *
 * At large system text sizes "Messages" and "Groups" no longer fit their slice
 * of the bar and the label truncates to "Mess…" / "Grou…", which reads worse
 * than a bare icon. Above the size where the widest label stops fitting, the bar
 * hides every label and centres the icons.
 *
 * The breakpoint is measured, not a chosen text size: it compares the widest
 * label's rendered width against the width one of five items has, so it follows
 * the screen width, the font and the platform's own scaling.
 *
 * Only Android scales tab labels. The bar (react-navigation's BottomTabItem)
 * sets allowFontScaling=false on iOS 13+, where the system uses the large
 * content viewer instead, so iOS labels stay at their base size and always fit.
 */
import { Platform } from 'react-native';

import { TabBarMaxWidth } from '@/constants/theme';
import { androidSpToDp } from '@/lib/android-font-scale';

/** The label font size (tabBarLabelStyle in the tabs layout). */
export const TAB_LABEL_FONT_SIZE = 11;
/** Widest label ("Messages") in the medium sans, in em (see tab-fit.test). */
export const WIDEST_TAB_LABEL_EM = 4.387;
/** react-navigation's BottomTabItem pads each item by 5 on each side (tabVerticalUiKit). */
const TAB_ITEM_PADDING = 5;
const TAB_COUNT = 5;

export function tabLabelsFit({
  windowWidth,
  fontScale,
  platform = Platform.OS,
}: {
  windowWidth: number;
  fontScale: number;
  platform?: string;
}): boolean {
  if (windowWidth <= 0) return true; // unmeasured (web server render): keep labels

  const barWidth = Math.min(windowWidth, TabBarMaxWidth);
  const available = barWidth / TAB_COUNT - 2 * TAB_ITEM_PADDING;

  // iOS tab labels don't font-scale (allowFontScaling=false); Android runs the curve.
  const labelSize =
    platform === 'android' ? androidSpToDp(TAB_LABEL_FONT_SIZE, fontScale) : TAB_LABEL_FONT_SIZE;
  const labelWidth = WIDEST_TAB_LABEL_EM * labelSize;

  return labelWidth <= available;
}
