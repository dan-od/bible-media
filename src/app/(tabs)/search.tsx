import { Feather } from '@expo/vector-icons';
import { getLocales } from 'expo-localization';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CrisisCard } from '@/components/search/CrisisCard';
import { FtsSource } from '@/components/search/FtsSource';
import { Screen, ThemedText } from '@/components/themed';
import { Fonts, MinTapTarget, Spacing } from '@/constants/theme';
import type { FtsHit } from '@/data/bible-db';
import { isWithinCanon } from '@/data/bible-bounds';
import { isCrisisQuery, resolveCrisisResources } from '@/data/crisis';
import { canonicalBookName, parseReference, rowTag, searchQuery, themesToRecord, type ReferenceRow } from '@/data/search';
import { BIBLE_DB_AVAILABLE } from '@/data/use-bible-db';
import { SEARCH_COPY, SUGGESTED_WORDS } from '@/data/search-hints';
import type { Passage } from '@/data/types';
import { renderPassage } from '@/data/verseStore';
import { useCollection } from '@/hooks/use-collection';
import { useOnline } from '@/hooks/use-online';
import { useProfile } from '@/hooks/use-profile';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useSearchHistory } from '@/hooks/use-search-history';
import { useTheme } from '@/hooks/use-theme';
import { tapLight } from '@/lib/haptics';


/** A fresh id for each jump to the feed, so reopening the same passage still
 * scrolls to it. Only ever called from a press handler, never during render. */
const newJumpId = () => String(Date.now());

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const { colors, semantic } = useTheme();
  const { profile } = useProfile();
  const { recordEngagement } = useCollection();
  const { history, record, remove, clear } = useSearchHistory();
  const online = useOnline();
  const router = useRouter();

  const [query, setQuery] = useState('');
  const trimmed = query.trim();
  const result = useMemo(() => searchQuery(query), [query]);

  // A query that names acute danger shows a support card above everything, and
  // is never written to history (see goTo / onSubmitEditing below). The region
  // is read once; its bundled numbers dial with no signal.
  const crisis = useMemo(() => isCrisisQuery(query), [query]);
  const region = useMemo(() => getLocales()[0]?.regionCode ?? null, []);
  const crisisResources = useMemo(() => resolveCrisisResources(region), [region]);

  // A reference with a chapter the canon carries opens the whole-Bible reading
  // surface (not just the curated feed). "Psalm 151" and other coordinates no
  // translation has don't resolve — they fall through to the empty state.
  const parsed = useMemo(() => parseReference(trimmed), [trimmed]);
  const refWithChapter = parsed !== null && parsed.chapter !== undefined;
  // A curated reference keeps its existing behaviour (it opens in the feed); only
  // a reference we don't carry as a curated passage offers "Read" into the full
  // Bible, so the two never both appear for the same reference.
  const curatedRef = result.kind === 'reference' && result.passages.length > 0;
  const readable =
    parsed !== null &&
    parsed.chapter !== undefined &&
    !curatedRef &&
    isWithinCanon(parsed.book, parsed.chapter, parsed.verse, parsed.verseEnd)
      ? parsed
      : null;

  // Full-text search: for any text that isn't a reference or a crisis query, on
  // native only. Theme results stay first and synchronous; these resolve after
  // and append below. The source is headless and mounted once (ftsArmed) the
  // first time a text search runs, so the database never opens on the launch path.
  const ftsEligible = trimmed !== '' && !crisis && !refWithChapter && BIBLE_DB_AVAILABLE;
  // null = searching; an array = resolved hits. Mounted (and so the lazy database
  // connection opened) only while a text search is eligible — never on launch, and
  // the value is only ever read while eligible, so it needs no reset when it isn't.
  const [ftsHits, setFtsHits] = useState<FtsHit[] | null>(null);

  // Coordinates the curated theme results already show, so a full-text hit never
  // repeats a verse that is already on screen above it.
  const ftsExclude = useMemo(() => {
    const s = new Set<string>();
    for (const p of result.passages) {
      const book = canonicalBookName(p.book);
      for (let v = p.verseStart; v <= p.verseEnd; v++) s.add(`${book}|${p.chapter}|${v}`);
    }
    return s;
  }, [result]);
  const ftsReady = ftsHits !== null;
  const ftsRows = ftsHits ?? [];

  const openingLine = (passage: Passage): string =>
    renderPassage(passage, profile.translationId)
      .verses.map((v) => v.text)
      .join(' ');

  // Opening a result remembers the search, records the themes the reader
  // searched for and found here (the local signal that shapes the feed — no
  // count is ever shown), then jumps to that passage in the feed. `at` makes
  // opening the same passage twice still count as a new jump.
  const goTo = (passage: Passage, themes: string[]) => {
    // Never let a cry for help land in recent searches — not even with history
    // on — where the next person to pick up the phone would see it.
    if (trimmed && !crisis) record(trimmed);
    recordEngagement(themes);
    tapLight();
    setQuery('');
    router.navigate({ pathname: '/', params: { passage: passage.id, at: newJumpId() } });
  };
  const open = (passage: Passage) => goTo(passage, themesToRecord(passage, result.themes));
  const openBook = (row: ReferenceRow) => {
    if (row.passage) goTo(row.passage, row.passage.themeTags);
  };
  // Open a chapter in the reading surface (the whole Bible). Remembers the search
  // like opening a passage does, but never a crisis query.
  const openReading = (book: string, chapter: number, verse?: number) => {
    if (trimmed && !crisis) record(trimmed);
    tapLight();
    setQuery('');
    router.push({
      pathname: '/read/[book]/[chapter]',
      params: { book, chapter: String(chapter), ...(verse !== undefined ? { v: String(verse) } : {}) },
    });
  };

  const runRecent = (q: string) => setQuery(q);
  const removeOne = (q: string) => {
    tapLight();
    remove(q);
  };

  const references = result.references ?? [];
  const hasRefs = references.length > 0;
  const hasThemeOrRef = result.passages.length > 0 || hasRefs || readable !== null;
  // The results area shows for any non-crisis query that has theme/reference
  // results, or an eligible full-text search that is still running or found
  // something. A bare book name shows its book row(s) even when no feeling
  // matched, so it is not the (centred) no-results state. Only a genuine miss
  // — including a full-text search that resolves to nothing — centres.
  const showResults =
    trimmed !== '' && !crisis && (hasThemeOrRef || (ftsEligible && (ftsRows.length > 0 || !ftsReady)));
  const showEmpty = trimmed !== '' && !crisis && !showResults;
  const showRecent = trimmed === '' && history.entries.length > 0;

  // Live-region text: the honest heading (no scores), announced on change.
  const refAnnounce = references.map((r) => r.book).join(' and ');
  const announce = showResults
    ? result.heading || refAnnounce
    : showEmpty
      ? 'Nothing matched that'
      : '';

  return (
    <Screen>
      <View style={{ paddingTop: insets.top + Spacing.four, paddingHorizontal: Spacing.five }}>
        <ThemedText variant="display" style={styles.title}>
          Search
        </ThemedText>
      </View>

      {/* Field — pinned under the title; never centred. */}
      <View style={styles.fieldWrap}>
        <View style={[styles.field, { borderColor: colors.hairline }]}>
          <Feather name="search" size={19} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => {
              if (trimmed && !crisis) record(trimmed);
            }}
            placeholder={SEARCH_COPY.placeholder}
            placeholderTextColor={colors.textSecondary}
            style={[styles.input, { color: colors.text, fontFamily: Fonts.sans }]}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Search Scripture"
            // RNW maps this to <input type="search"> for a native clear button.
            {...(Platform.OS === 'web' ? { inputMode: 'search' } : {})}
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}>
              <Feather name="x" size={18} color={colors.textSecondary} />
            </Pressable>
          )}
        </View>
      </View>

      {!online && (
        <Text style={[styles.offline, { color: colors.textSecondary, borderColor: colors.hairline }]}>
          Searching your downloaded King James text. Licensed versions need a connection.
        </Text>
      )}

      <Text accessibilityLiveRegion="polite" style={styles.srOnly}>
        {announce}
      </Text>

      {/* Acute-danger card: above everything, results still render below it. */}
      {crisis && <CrisisCard resources={crisisResources} />}

      {/* Headless: opens the bundled database lazily and reports full-text hits
          up through onHits. Renders nothing; the section below shows them. */}
      {ftsEligible && (
        <FtsSource
          query={trimmed}
          translation={profile.translationId}
          exclude={ftsExclude}
          onHits={setFtsHits}
        />
      )}

      {showResults ? (
        <ResultsFade heading={result.heading || refAnnounce}>
          <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            {/* A reference we don't carry curated: offer the full chapter in reading. */}
            {readable && (
              <>
                <Text style={[styles.caps, { color: colors.textSecondary }]}>Reference</Text>
                <Pressable
                  onPress={() => openReading(readable.book, readable.chapter!, readable.verse)}
                  accessibilityRole="button"
                  accessibilityLabel={`Read ${readable.reference}`}
                  style={[styles.resultRow, { borderTopColor: colors.hairline }]}>
                  <View style={styles.resultText}>
                    <Text style={[styles.opening, { color: colors.text }]}>Read {readable.reference}</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.textSecondary} style={styles.chev} />
                </Pressable>
              </>
            )}

            {/* Bare book name: the "Read the book of X" row(s) pinned on top. */}
            {hasRefs && (
              <>
                <Text style={[styles.caps, { color: colors.textSecondary }]}>Reference</Text>
                {references.map((row) =>
                  row.passage ? (
                    <Pressable
                      key={row.book}
                      onPress={() => openBook(row)}
                      accessibilityRole="button"
                      accessibilityLabel={row.label}
                      style={[styles.resultRow, { borderTopColor: colors.hairline }]}>
                      <View style={styles.resultText}>
                        <Text style={[styles.opening, { color: colors.text }]}>{row.label}</Text>
                      </View>
                      <Feather name="chevron-right" size={18} color={colors.textSecondary} style={styles.chev} />
                    </Pressable>
                  ) : (
                    // We carry nothing from this book yet: say so instead of a
                    // button that would open the feed somewhere unrelated.
                    <View
                      key={row.book}
                      accessible
                      accessibilityLabel={`${row.book}: not in this library yet`}
                      style={[styles.resultRow, { borderTopColor: colors.hairline }]}>
                      <View style={styles.resultText}>
                        <Text style={[styles.opening, { color: colors.textSecondary }]}>{row.book}</Text>
                        <Text style={[styles.unavailable, { color: colors.textSecondary }]}>
                          Not in this library yet
                        </Text>
                      </View>
                    </View>
                  ),
                )}
              </>
            )}

            {result.passages.length > 0 && (
              <>
                <Text style={[styles.caps, hasRefs && styles.sectionGap, { color: colors.textSecondary }]}>
                  {result.heading}
                </Text>
                {result.passages.map((p) => {
                  const tag = rowTag(p, result.themes);
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => open(p)}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${p.reference}`}
                      style={[styles.resultRow, { borderTopColor: colors.hairline }]}>
                      <View style={styles.resultText}>
                        <Text style={[styles.caps, { color: colors.textSecondary }]}>{p.reference}</Text>
                        <Text style={[styles.opening, { color: colors.text }]} numberOfLines={2}>
                          {openingLine(p)}
                        </Text>
                        <Text style={[styles.tag, { color: semantic.starred }]}>{tag}</Text>
                      </View>
                      <Feather name="chevron-right" size={18} color={colors.textSecondary} style={styles.chev} />
                    </Pressable>
                  );
                })}
              </>
            )}

            {/* Bare book that matched no feeling: say so plainly, don't centre. */}
            {hasRefs && result.passages.length === 0 && (
              <ThemedText variant="body" muted style={styles.footerNote}>
                {references.some((r) => r.passage)
                  ? `No feeling matched “${trimmed}”. ${SEARCH_COPY.noFeelingWithBook}`
                  : `No feeling matched “${trimmed}”. ${SEARCH_COPY.noFeelingWithoutBook}`}
              </ThemedText>
            )}

            {result.passages.length > 0 && (
              <ThemedText variant="body" muted style={styles.footerNote}>
                What you open from here shapes your feed.
              </ThemedText>
            )}

            {/* Full text: a clearly separate section below the curated results,
                deduped against them. Opens the verse in the reading surface. */}
            {ftsEligible && (ftsRows.length > 0 || !ftsReady) && (
              <View style={hasThemeOrRef ? styles.ftsBlock : undefined}>
                <Text style={[styles.caps, { color: colors.textSecondary }]}>
                  {hasThemeOrRef ? 'Also in the full text' : 'In the full text'}
                </Text>
                {!ftsReady ? (
                  <Text style={[styles.ftsSearching, { color: colors.textSecondary }]}>
                    Searching the {profile.translationId}…
                  </Text>
                ) : (
                  ftsRows.map((h) => (
                    <Pressable
                      key={`${h.book}|${h.chapter}|${h.verse}`}
                      onPress={() => openReading(h.book, h.chapter, h.verse)}
                      accessibilityRole="button"
                      accessibilityLabel={`Read ${h.book} ${h.chapter}:${h.verse}`}
                      style={[styles.resultRow, { borderTopColor: colors.hairline }]}>
                      <View style={styles.resultText}>
                        <Text style={[styles.caps, { color: colors.textSecondary }]}>
                          {h.book} {h.chapter}:{h.verse}
                        </Text>
                        <Text style={[styles.opening, { color: colors.text }]} numberOfLines={2}>
                          {h.text}
                        </Text>
                      </View>
                      <Feather name="chevron-right" size={18} color={colors.textSecondary} style={styles.chev} />
                    </Pressable>
                  ))
                )}
              </View>
            )}
          </ScrollView>
        </ResultsFade>
      ) : crisis ? (
        // Crisis query with no passage results: the card above is the whole
        // response — don't follow it with "try a word for how you're feeling".
        null
      ) : showEmpty ? (
        <View style={styles.centre}>
          <Feather name="search" size={34} color={colors.textSecondary} />
          <ThemedText variant="display" style={styles.emptyTitle}>
            Nothing matched that
          </ThemedText>
          <ThemedText variant="body" muted style={styles.emptyBody}>
            {SEARCH_COPY.emptyBody}
          </ThemedText>
          <View style={styles.chips}>
            {SUGGESTED_WORDS.map((s) => (
              <Chip key={s} label={s} onPress={() => setQuery(s)} />
            ))}
          </View>
        </View>
      ) : showRecent ? (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.recentHead}>
            <Text style={[styles.caps, { color: colors.textSecondary }]}>Recent</Text>
            <Pressable
              onPress={() => {
                tapLight();
                clear();
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear all recent searches"
              hitSlop={8}
              style={styles.clearAll}>
              <Text style={[styles.clearAllText, { color: colors.textSecondary }]}>Clear all</Text>
            </Pressable>
          </View>
          {history.entries.map((q) => (
            <RecentRow key={q} query={q} onRun={() => runRecent(q)} onRemove={() => removeOne(q)} />
          ))}
          <ThemedText variant="body" muted style={styles.footerNote}>
            {profile.keepSearchHistory
              ? 'Swipe a search left to remove it, or turn history off in Settings, on the You tab.'
              : 'History is off, so new searches aren’t saved. Turn it back on in Settings, on the You tab.'}
          </ThemedText>
        </ScrollView>
      ) : (
        // Start state: empty field, no history yet. Pinned to the top, not
        // centred (only the no-results state centres).
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ThemedText variant="body" muted style={styles.startBody}>
            {SEARCH_COPY.startBody}
          </ThemedText>
          <View style={[styles.chips, styles.chipsStart]}>
            {SUGGESTED_WORDS.map((s) => (
              <Chip key={s} label={s} onPress={() => setQuery(s)} />
            ))}
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

/** A recent-search row: tap the term to re-run it; a visible trash button (and,
 * on native, swipe-left) removes it. The delete action names the term. */
function RecentRow({ query, onRun, onRemove }: { query: string; onRun: () => void; onRemove: () => void }) {
  const { colors, semantic } = useTheme();

  const row = (
    <View style={[styles.recentRow, { borderTopColor: colors.hairline, backgroundColor: colors.background }]}>
      <Pressable onPress={onRun} accessibilityRole="button" accessibilityLabel={`Search ${query} again`} style={styles.recentTerm}>
        <Text style={[styles.recentText, { color: colors.text }]} numberOfLines={1}>
          {query}
        </Text>
      </Pressable>
      <Pressable
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${query} from history`}
        hitSlop={8}
        style={styles.trash}>
        <Feather name="trash-2" size={18} color={colors.textSecondary} />
      </Pressable>
    </View>
  );

  // Native: swipe left to reveal a delete action. Web: the visible trash button
  // is the affordance (swipe gestures aren't wired for the browser preview).
  if (Platform.OS === 'web') return row;

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      renderRightActions={() => (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${query} from history`}
          style={[styles.swipeDelete, { backgroundColor: semantic.prayer }]}>
          <Feather name="trash-2" size={18} color={colors.onInk} />
          <Text style={[styles.swipeDeleteText, { color: colors.onInk }]}>Delete</Text>
        </Pressable>
      )}>
      {row}
    </ReanimatedSwipeable>
  );
}

function Chip({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Search ${label}`}
      style={[styles.chip, { borderColor: colors.hairline, backgroundColor: colors.backgroundElement }]}>
      <Text style={[styles.chipText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

/** Fades the results in as a group (180ms ease-out), no per-row stagger. A new
 * heading remounts it, so each fresh result set fades once. Honours reduce-motion. */
function ResultsFade({ heading, children }: { heading: string; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(reduced ? 1 : 0));

  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      return;
    }
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [heading, reduced, opacity]);

  return <Animated.View style={[styles.fade, { opacity }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  title: { fontSize: 34, lineHeight: 40 },
  fieldWrap: { paddingHorizontal: Spacing.five, paddingTop: Spacing.three, paddingBottom: Spacing.three },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.four,
    minHeight: 48,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: Spacing.two },
  offline: {
    marginHorizontal: Spacing.five,
    marginBottom: Spacing.two,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  fade: { flex: 1 },
  scroll: { paddingHorizontal: Spacing.five, paddingBottom: Spacing.seven, gap: Spacing.one },
  caps: { fontFamily: Fonts.sansSemiBold, fontSize: 11, letterSpacing: 1.3, textTransform: 'uppercase' },
  sectionGap: { paddingTop: Spacing.four },

  // Result rows
  resultRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: MinTapTarget,
  },
  resultText: { flex: 1, gap: 5 },
  opening: { fontFamily: Fonts.serifText, fontSize: 16, lineHeight: 23 },
  tag: { fontFamily: Fonts.sansMedium, fontSize: 13 },
  unavailable: { fontFamily: Fonts.sans, fontSize: 13 },
  chev: { marginTop: Spacing.one },
  footerNote: { fontSize: 13, lineHeight: 19, paddingTop: Spacing.four },

  // Full-text section
  ftsBlock: { paddingTop: Spacing.five },
  ftsSearching: { fontFamily: Fonts.sans, fontSize: 14, paddingTop: Spacing.two },

  // Empty (no-results) — the one centred state
  centre: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.five },
  emptyTitle: { fontSize: 28, lineHeight: 34, textAlign: 'center' },
  emptyBody: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  chips: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap', justifyContent: 'center' },
  chipsStart: { justifyContent: 'flex-start', paddingTop: Spacing.three },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, minHeight: MinTapTarget, justifyContent: 'center' },
  chipText: { fontFamily: Fonts.sansMedium, fontSize: 14 },

  // Recent
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clearAll: { minHeight: MinTapTarget, justifyContent: 'center' },
  clearAllText: { fontFamily: Fonts.sansMedium, fontSize: 13 },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  recentTerm: { flex: 1, minHeight: MinTapTarget, justifyContent: 'center' },
  recentText: { fontFamily: Fonts.sansMedium, fontSize: 16 },
  trash: { width: MinTapTarget, height: MinTapTarget, alignItems: 'center', justifyContent: 'center' },
  swipeDelete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two, paddingHorizontal: Spacing.five },
  swipeDeleteText: { fontFamily: Fonts.sansSemiBold, fontSize: 13 },

  startBody: { fontSize: 15, lineHeight: 22, paddingTop: Spacing.two },
});
