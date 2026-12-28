/**
 * Your circle: make a code to hand someone, enter a code they gave you, and see and
 * manage your connections. People are found only by a code — there is no name search.
 *
 * The flow looks the same whether the other person is an adult or a minor; nothing here
 * reads age. Accepting your first connection asks which of your "My circle" notes it may
 * see (they were marked before you had a circle), and the database keeps them invisible
 * until you confirm.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrorLine, Field } from '@/components/account/Field';
import { Screen, ThemedText } from '@/components/themed';
import { Button } from '@/components/ui/Button';
import { Fonts, MinTapTarget, Spacing } from '@/constants/theme';
import { noteList } from '@/data/collection';
import { useAccount } from '@/hooks/use-account';
import { useCollection } from '@/hooks/use-collection';
import { useConnections } from '@/hooks/use-connections';
import { useTheme } from '@/hooks/use-theme';

/** Group the code for reading aloud: ABCD EFGH JK. */
function groupCode(code: string): string {
  return code.replace(/(.{4})/g, '$1 ').trim();
}

export default function CircleScreen() {
  const insets = useSafeAreaInsets();
  const { colors, semantic } = useTheme();
  const { account } = useAccount();
  const { collection } = useCollection();
  const circle = useConnections();

  const [codeInput, setCodeInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);
  const [redeemErr, setRedeemErr] = useState<string | null>(null);
  // The first-accept note confirmation: which connection we're accepting, and the notes.
  const [confirming, setConfirming] = useState<number | null>(null);
  const circleNotes = useMemo(() => noteList(collection).filter((n) => n.visibility === 'circle'), [collection]);
  const [share, setShare] = useState<Record<string, boolean>>({});

  if (!account) {
    return (
      <Screen>
        <View style={[styles.header, { paddingTop: insets.top + Spacing.four }]}>
          <Button label="Back" variant="ghost" size="sm" onPress={() => router.back()} />
        </View>
        <View style={styles.center}>
          <ThemedText variant="display" style={styles.emptyTitle}>
            Sign in to build a circle
          </ThemedText>
          <ThemedText variant="body" muted style={styles.emptyBody}>
            A circle is people you connect with by a code you hand each other. Sign in to start one.
          </ThemedText>
          <Button label="Sign in" onPress={() => router.push('/account')} />
        </View>
      </Screen>
    );
  }

  const onRedeem = async () => {
    if (redeemBusy) return;
    const code = codeInput.replace(/[^A-Za-z0-9]/g, '');
    if (code.length < 10) return setRedeemErr('A code is ten characters.');
    setRedeemBusy(true);
    setRedeemErr(null);
    setRedeemMsg(null);
    try {
      const result = await circle.redeem(code);
      if (result.status === 'pending') {
        setRedeemMsg('Request sent. You’ll connect once they accept.');
        setCodeInput('');
      } else if (result.status === 'accepted') {
        setRedeemMsg('Connected.');
        setCodeInput('');
      } else if (result.status === 'own_code') {
        setRedeemErr('That’s your own code — share it with someone else.');
      } else {
        setRedeemErr('That code didn’t work. Codes are single-use and expire.');
      }
    } catch {
      setRedeemErr('Couldn’t reach the server. Try again.');
    } finally {
      setRedeemBusy(false);
    }
  };

  const startAccept = (connectionId: number) => {
    // The first time, let the person choose which circle notes the new connection sees.
    if (!circle.hasAcceptedBefore && circleNotes.length > 0) {
      setShare(Object.fromEntries(circleNotes.map((n) => [n.clientId, true])));
      setConfirming(connectionId);
      return;
    }
    void circle.accept(connectionId).catch(() => Alert.alert('Couldn’t accept', 'Try again.'));
  };

  const confirmAccept = async () => {
    if (confirming == null) return;
    const toShare = circleNotes.filter((n) => share[n.clientId]).map((n) => n.clientId);
    const id = confirming;
    setConfirming(null);
    await circle.accept(id, toShare).catch(() => Alert.alert('Couldn’t accept', 'Try again.'));
  };

  const askRemove = (id: number, name: string | null) =>
    Alert.alert(
      'Remove connection',
      `Remove ${name ?? 'this person'}? Your one-to-one messages with them are deleted. This can’t be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void circle.remove(id) },
      ],
    );

  const askBlock = (id: number) =>
    Alert.alert('Block', 'Block this person? They won’t be able to connect with you.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: () => void circle.block(id) },
    ]);

  const caps = [styles.caps, { color: colors.textSecondary }];

  return (
    <Screen>
      <View style={[styles.header, { paddingTop: insets.top + Spacing.four }]}>
        <Button label="Back" variant="ghost" size="sm" onPress={() => router.back()} />
      </View>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + Spacing.six }]}
        showsVerticalScrollIndicator={false}>
        <ThemedText variant="display" style={styles.title}>
          Your circle
        </ThemedText>

        {/* Your code */}
        <View style={[styles.card, { borderColor: colors.hairline }]}>
          <Text style={caps}>Your invite code</Text>
          {circle.myCode ? (
            <>
              <Text style={[styles.code, { color: colors.text }]} accessibilityLabel={`Your code is ${circle.myCode.code}`}>
                {groupCode(circle.myCode.code)}
              </Text>
              <ThemedText variant="body" muted style={styles.cardBody}>
                Hand this to one person. It works once and expires within a day. When they enter it, you’ll be asked to accept.
              </ThemedText>
              <View style={styles.row}>
                <Button label="New code" variant="ghost" size="sm" onPress={() => void circle.createCode()} />
                <Button label="Revoke" variant="ghost" size="sm" onPress={() => void circle.revokeCode()} />
              </View>
            </>
          ) : (
            <>
              <ThemedText variant="body" muted style={styles.cardBody}>
                Make a code and hand it to someone in person. It works once and expires within a day.
              </ThemedText>
              <Button label="Create a code" size="sm" onPress={() => void circle.createCode()} />
            </>
          )}
        </View>

        {/* Enter a code */}
        <View style={styles.section}>
          <Text style={caps}>Enter a code</Text>
          <Field
            label="Their code"
            value={groupCode(codeInput)}
            onChangeText={(t) => setCodeInput(t.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10))}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={onRedeem}
            placeholder="ABCD EFGH JK"
          />
          <Button label={redeemBusy ? 'Connecting…' : 'Connect'} size="sm" onPress={onRedeem} />
          {redeemMsg && (
            <Text accessibilityLiveRegion="polite" style={[styles.ok, { color: semantic.finished }]}>
              {redeemMsg}
            </Text>
          )}
          <ErrorLine message={redeemErr} />
        </View>

        {circle.error && <ErrorLine message={circle.error} />}

        {/* Requests to me */}
        {circle.incoming.length > 0 && (
          <View style={styles.section}>
            <Text style={caps}>Requests</Text>
            {circle.incoming.map((c) => (
              <View key={c.id} style={[styles.rowItem, { borderTopColor: colors.hairline }]}>
                <ThemedText variant="body" style={styles.flex1}>
                  Someone entered your code
                </ThemedText>
                <Button label="Accept" size="sm" onPress={() => startAccept(c.id)} />
                <Button label="Decline" variant="ghost" size="sm" onPress={() => askRemove(c.id, c.name)} />
              </View>
            ))}
          </View>
        )}

        {/* Waiting on them */}
        {circle.outgoing.length > 0 && (
          <View style={styles.section}>
            <Text style={caps}>Waiting</Text>
            {circle.outgoing.map((c) => (
              <View key={c.id} style={[styles.rowItem, { borderTopColor: colors.hairline }]}>
                <ThemedText variant="body" muted style={styles.flex1}>
                  Waiting for them to accept
                </ThemedText>
                <Button label="Cancel" variant="ghost" size="sm" onPress={() => askRemove(c.id, c.name)} />
              </View>
            ))}
          </View>
        )}

        {/* Accepted circle */}
        <View style={styles.section}>
          <Text style={caps}>People in your circle</Text>
          {circle.accepted.length === 0 ? (
            <ThemedText variant="body" muted style={styles.cardBody}>
              No one yet. Trade a code with someone to connect.
            </ThemedText>
          ) : (
            circle.accepted.map((c) => (
              <View key={c.id} style={[styles.rowItem, { borderTopColor: colors.hairline }]}>
                <ThemedText variant="body" style={styles.flex1}>
                  {c.name ?? 'Connected'}
                </ThemedText>
                <Button label="Block" variant="ghost" size="sm" onPress={() => askBlock(c.id)} />
                <Button label="Remove" variant="ghost" size="sm" onPress={() => askRemove(c.id, c.name)} />
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* First-accept: which circle notes may this connection see? */}
      {confirming != null && (
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.background + 'EE' }]}>
          <View style={[styles.sheet, { backgroundColor: colors.backgroundElement, borderColor: colors.hairline }]}>
            <ThemedText variant="display" style={styles.sheetTitle}>
              Notes for your circle
            </ThemedText>
            <ThemedText variant="body" muted style={styles.cardBody}>
              You marked these “My circle” before you had a circle. Choose which this connection may see. You can change a
              note to private any time.
            </ThemedText>
            <ScrollView style={styles.sheetList}>
              {circleNotes.map((n) => (
                <Pressable
                  key={n.clientId}
                  onPress={() => setShare((s) => ({ ...s, [n.clientId]: !s[n.clientId] }))}
                  style={[styles.noteRow, { borderTopColor: colors.hairline }]}>
                  <Text style={[styles.noteBody, { color: colors.text }]} numberOfLines={2}>
                    {n.body}
                  </Text>
                  <Switch
                    value={!!share[n.clientId]}
                    onValueChange={(v) => setShare((s) => ({ ...s, [n.clientId]: v }))}
                    trackColor={{ true: semantic.finished, false: colors.hairline }}
                    thumbColor={colors.background}
                    accessibilityLabel={`Share this note with your circle`}
                  />
                </Pressable>
              ))}
            </ScrollView>
            <View style={styles.row}>
              <Button label="Accept" onPress={() => void confirmAccept()} style={styles.flex1} />
            </View>
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: Spacing.four, alignItems: 'flex-start' },
  scroll: { paddingHorizontal: Spacing.five, gap: Spacing.five, paddingTop: Spacing.three },
  title: { fontSize: 34, lineHeight: 40 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.four, paddingHorizontal: Spacing.five },
  emptyTitle: { fontSize: 28, lineHeight: 34, textAlign: 'center' },
  emptyBody: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  card: { padding: Spacing.four, borderRadius: 16, borderWidth: 1, gap: Spacing.three },
  cardBody: { fontSize: 13, lineHeight: 19 },
  code: { fontFamily: Fonts.serifDisplay, fontSize: 30, lineHeight: 36, letterSpacing: 2 },
  caps: { fontFamily: Fonts.sansSemiBold, fontSize: 11, letterSpacing: 1.3, textTransform: 'uppercase' },
  section: { gap: Spacing.three },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: MinTapTarget,
  },
  flex1: { flex: 1 },
  ok: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20 },
  sheetBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  sheet: { borderTopWidth: 1, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: Spacing.five, gap: Spacing.three, maxHeight: '80%' },
  sheetTitle: { fontSize: 24, lineHeight: 30 },
  sheetList: { flexGrow: 0 },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: MinTapTarget,
  },
  noteBody: { flex: 1, fontFamily: Fonts.serifText, fontSize: 16, lineHeight: 23 },
});
