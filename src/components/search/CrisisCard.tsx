import { Feather } from '@expo/vector-icons';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed';
import { Fonts, MinTapTarget, Spacing } from '@/constants/theme';
import type { CrisisLine, CrisisResources } from '@/data/crisis';
import { useTheme } from '@/hooks/use-theme';
import { tapLight } from '@/lib/haptics';

/**
 * The support card shown above search results when a query names acute danger
 * (see src/data/crisis.ts). It never hides the results — it just comes first.
 *
 * The numbers are bundled, so Call/Text work with no signal. The copy opens
 * "If you or someone you know…" so it fits the person carrying a friend's
 * disclosure as much as their own, and it assumes nothing — a youth leader who
 * tripped a term just reads past a card that accused them of nothing. It does
 * not quote Scripture: in the moment that matters, a verse can land as a
 * deflection, and the comforting passages are a scroll below this anyway.
 */
export function CrisisCard({ resources }: { resources: CrisisResources }) {
  const { colors, semantic } = useTheme();

  const call = (tel: string) => {
    tapLight();
    Linking.openURL(`tel:${tel}`).catch(() => {});
  };
  const text = (sms: string, body?: string) => {
    tapLight();
    const sep = Platform.OS === 'ios' ? '&' : '?';
    Linking.openURL(body ? `sms:${sms}${sep}body=${encodeURIComponent(body)}` : `sms:${sms}`).catch(() => {});
  };
  const openDirectory = (url: string) => {
    tapLight();
    Linking.openURL(url).catch(() => {});
  };

  // Bundled, dialable lines, or — when we carry none for this region — the
  // online directory. The copy adapts: "these lines are free and open day and
  // night" is only true when we are actually showing lines.
  const hasLines = resources.lines.length > 0;

  return (
    <View
      accessible={false}
      style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.hairline }]}>
      <View style={styles.head}>
        <Feather name="life-buoy" size={20} color={semantic.prayer} />
        <ThemedText variant="semibold" style={styles.heading}>
          You don’t have to face this alone
        </ThemedText>
      </View>

      <ThemedText variant="body" muted style={styles.body}>
        {hasLines
          ? 'If you or someone you know is thinking about suicide, or someone is hurting you, please reach out. These lines are free, and open day and night.'
          : 'If you or someone you know is thinking about suicide, or someone is hurting you, please reach out. You don’t have to carry it alone.'}
      </ThemedText>

      {hasLines
        ? resources.lines.map((line) => <LineRow key={line.org} line={line} onCall={call} onText={text} />)
        : resources.directory
          ? (
            <Pressable
              onPress={() => openDirectory(resources.directory!)}
              accessibilityRole="link"
              accessibilityLabel="Find a helpline near you — opens a directory in your browser"
              style={[styles.line, styles.directory, { borderTopColor: colors.hairline }]}>
              <View style={styles.lineText}>
                <Text style={[styles.org, { color: colors.text }]}>Find a helpline near you</Text>
                <Text style={[styles.note, { color: colors.textSecondary }]}>Opens a directory for your area</Text>
              </View>
              <Feather name="external-link" size={18} color={colors.textSecondary} />
            </Pressable>
          )
          : null}

      {resources.emergency ? (
        <Pressable
          onPress={() => call(resources.emergency!)}
          accessibilityRole="button"
          accessibilityLabel={`In an emergency, call ${resources.emergency}`}
          style={styles.emergency}>
          <Feather name="alert-circle" size={15} color={colors.textSecondary} />
          <Text style={[styles.emergencyText, { color: colors.textSecondary }]}>
            In an emergency, call {resources.emergency} now.
          </Text>
        </Pressable>
      ) : (
        <Text style={[styles.emergencyText, styles.emergencyPlain, { color: colors.textSecondary }]}>
          In an emergency, call your local emergency number.
        </Text>
      )}
    </View>
  );
}

/** One helpline: its name, and a Call and/or Text action for its bundled number. */
function LineRow({
  line,
  onCall,
  onText,
}: {
  line: CrisisLine;
  onCall: (tel: string) => void;
  onText: (sms: string, body?: string) => void;
}) {
  const { colors } = useTheme();

  return (
    <View style={[styles.line, { borderTopColor: colors.hairline }]}>
      <View style={styles.lineText}>
        <Text style={[styles.org, { color: colors.text }]}>{line.org}</Text>
        {line.note ? <Text style={[styles.note, { color: colors.textSecondary }]}>{line.note}</Text> : null}
      </View>
      <View style={styles.actions}>
        {line.tel ? (
          <Pressable
            onPress={() => onCall(line.tel!)}
            accessibilityRole="button"
            accessibilityLabel={`Call ${line.org} on ${line.display}`}
            style={[styles.action, { borderColor: colors.hairline }]}>
            <Feather name="phone" size={15} color={colors.text} />
            <Text style={[styles.actionText, { color: colors.text }]}>{line.display}</Text>
          </Pressable>
        ) : null}
        {line.sms ? (
          <Pressable
            onPress={() => onText(line.sms!, line.smsBody)}
            accessibilityRole="button"
            accessibilityLabel={
              line.smsBody
                ? `Text ${line.smsBody} to ${line.sms}`
                : `Text ${line.org} on ${line.sms}`
            }
            style={[styles.action, { borderColor: colors.hairline }]}>
            <Feather name="message-circle" size={15} color={colors.text} />
            <Text style={[styles.actionText, { color: colors.text }]}>
              {line.tel ? 'Text' : line.display}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.five,
    marginBottom: Spacing.three,
    padding: Spacing.four,
    borderWidth: 1,
    borderRadius: 16,
    gap: Spacing.two,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  heading: { fontSize: 17, lineHeight: 23, flex: 1 },
  body: { fontSize: 14, lineHeight: 20 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingTop: Spacing.three,
    marginTop: Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexWrap: 'wrap',
  },
  directory: { minHeight: MinTapTarget },
  lineText: { flex: 1, minWidth: 120, gap: 2 },
  org: { fontFamily: Fonts.sansMedium, fontSize: 14, lineHeight: 19 },
  note: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 16 },
  actions: { flexDirection: 'row', gap: Spacing.two },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    minHeight: MinTapTarget,
  },
  actionText: { fontFamily: Fonts.sansSemiBold, fontSize: 14 },
  emergency: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: MinTapTarget },
  emergencyText: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, flex: 1 },
  emergencyPlain: { paddingTop: Spacing.two },
});
