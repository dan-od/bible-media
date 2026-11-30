import { Feather } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
// expo-router vendors react-navigation's bottom-tabs (there is no standalone
// @react-navigation/bottom-tabs package installed); BottomTabBar is the default
// bar we wrap to cap and centre its items.
import { BottomTabBar } from 'expo-router/build/react-navigation/bottom-tabs/index';
import { StyleSheet, useWindowDimensions, View, type ColorValue } from 'react-native';

import { Fonts, MinTapTarget, TabBarMaxWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tabLabelsFit } from '@/lib/tab-fit';

type FeatherName = keyof typeof Feather.glyphMap;

/**
 * Five tabs: Feed, Search, Groups, Messages, You.
 *
 * Standard expo-router tab bar themed against the design tokens. The bar's
 * background spans the full width (via the custom tabBar wrapper), while its
 * five items are capped to a reading-width measure and centred, so they don't
 * spread across a tablet or a wide web window.
 */
export default function TabsLayout() {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  // Above the size where the widest label stops fitting its item, show icons
  // only rather than truncating "Messages"/"Groups" (lib/tab-fit).
  const showLabels = tabLabelsFit({ windowWidth: width, fontScale });

  return (
    <Tabs
      tabBar={(props) => (
        <View
          style={[
            styles.tabBarOuter,
            { backgroundColor: colors.background, borderTopColor: colors.hairline },
          ]}>
          <View style={styles.tabBarInner}>
            <BottomTabBar {...props} />
          </View>
        </View>
      )}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textSecondary,
        // The wrapper carries the background and top border (full width); keep
        // the inner bar transparent so it doesn't draw a second border. Android
        // gives the bar elevation 8, which on a transparent view draws a grey
        // shadow box around and through it; the wrapper's border does that job.
        // (iOS has no elevation.)
        tabBarStyle: { backgroundColor: 'transparent', borderTopWidth: 0, elevation: 0 },
        tabBarItemStyle: { minHeight: MinTapTarget },
        tabBarLabelStyle: { fontFamily: Fonts.sansMedium, fontSize: 11 },
        tabBarShowLabel: showLabels,
      }}>
      <Tabs.Screen name="index" options={{ title: 'Feed', tabBarIcon: icon('book-open') }} />
      <Tabs.Screen name="search" options={{ title: 'Search', tabBarIcon: icon('search') }} />
      <Tabs.Screen name="groups" options={{ title: 'Groups', tabBarIcon: icon('users') }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages', tabBarIcon: icon('message-circle') }} />
      <Tabs.Screen name="you" options={{ title: 'You', tabBarIcon: icon('user') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarOuter: { alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  tabBarInner: { width: '100%', maxWidth: TabBarMaxWidth },
});

function icon(name: FeatherName) {
  // This is a tabBarIcon render prop, not a component — the display-name rule
  // is a false positive here.
  // eslint-disable-next-line react/display-name
  return ({ color, size }: { color: ColorValue; size: number }) => (
    <Feather name={name} size={size} color={color as string} />
  );
}
