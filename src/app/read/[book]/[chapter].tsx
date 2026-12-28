/**
 * The reading surface: one chapter of the full Bible, in the reader's chosen
 * translation (BSB by default), set in the text serif and sized from THIS
 * chapter's widest word (lib/reading-fit + the `chapter` metric), so no word
 * breaks mid-word at any system text size and a long name in one chapter never
 * shrinks another. Reached as /read/<Book>/<chapter> (optionally ?v=<verse>).
 *
 * Data is native-only (expo-sqlite over the bundled asset). On web the database
 * is absent, so the screen shows a plain message rather than throwing — full
 * Bible reading and full-text search are an app feature (see use-bible-db.web).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Screen, ThemedText } from '@/components/themed';
import { Fonts, Spacing } from '@/constants/theme';
import { chapterCount, chapterMetric, chapterVerses, type BibleVerse } from '@/data/bible-db';
import { BIBLE_DB_AVAILABLE, useBibleDb } from '@/data/use-bible-db';
import { useProfile } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import { READING_FONT_SIZE, readingCeiling, readingLayout, readingPadding } from '@/lib/reading-fit';

/** The AX5 reading floor (lib reading-metrics guard): below it, suggest rotating. */
const READING_FLOOR = 34;

interface Loaded {
  /** translation|book|chapter this was loaded for; identifies a stale read. */
  key: string;
  verses: BibleVerse[];
  /** The chapter's widest run (em); 1 is a safe floor if the metric is missing. */
  widestEm: number;
  /** Chapters in this book, for the next/previous bounds. */
  chapters: number;
}

export default function ReadChapter() {
  const params = useLocalSearchParams<{ book: string; chapter: string; v?: string }>();
  const book = typeof params.book === 'string' ? params.book : '';
  const chapter = Number(params.chapter);
  const focusVerse = params.v ? Number(params.v) : undefined;

  const { profile } = useProfile();
  const translation = profile.translationId;
  const db = useBibleDb();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const loadKey = `${translation}|${book}|${chapter}`;
  const valid = !!book && Number.isFinite(chapter) && chapter >= 1;
  const ready = loaded?.key === loadKey;

  useEffect(() => {
    if (!db || !valid || ready) return;
    let active = true;
    void (async () => {
      const [verses, metric, chapters] = await Promise.all([
        chapterVerses(db, translation, book, chapter),
        chapterMetric(db, translation, book, chapter),
        chapterCount(db, book),
      ]);
      if (active) setLoaded({ key: loadKey, verses, widestEm: metric?.widestEm ?? 1, chapters });
    })();
    return () => {
      active = false;
    };
  }, [db, valid, ready, loadKey, translation, book, chapter]);

  const layout = useMemo(
    () => readingLayout({ windowWidth: width, fontScale, widestEm: loaded?.widestEm ?? 1 }),
    [width, fontScale, loaded?.widestEm],
  );

  const title = `${book}${Number.isFinite(chapter) ? ` ${chapter}` : ''}`;
  const header = (
    <View style={[styles.header, { paddingTop: insets.top + Spacing.two, borderBottomColor: colors.hairline }]}>
      <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
        <ThemedText variant="body" style={[styles.backGlyph, { color: colors.text }]}>
          ‹
        </ThemedText>
      </Pressable>
      <ThemedText variant="display" numberOfLines={1} style={styles.title}>
        {title}
      </ThemedText>
      <ThemedText variant="semibold" style={[styles.translation, { color: colors.textSecondary }]}>
        {translation}
      </ThemedText>
    </View>
  );

  // Web / no database: full-Bible reading is native-only. A plain message, never a throw.
  if (!BIBLE_DB_AVAILABLE || !db) {
    return (
      <Screen>
        {header}
        <View style={styles.message}>
          <ThemedText variant="serif" style={styles.messageText}>
            Full-Bible reading is in the app. Open {title} on your phone to read it here.
          </ThemedText>
        </View>
      </Screen>
    );
  }

  if (!valid) {
    return (
      <Screen>
        {header}
        <View style={styles.message}>
          <ThemedText variant="serif" style={styles.messageText}>
            Pick a chapter to read.
          </ThemedText>
        </View>
      </Screen>
    );
  }

  if (!ready) {
    return (
      <Screen>
        {header}
        <View style={styles.message}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      </Screen>
    );
  }

  if (!loaded || loaded.verses.length === 0) {
    return (
      <Screen>
        {header}
        <View style={styles.message}>
          <ThemedText variant="serif" style={styles.messageText}>
            That chapter isn’t in the {translation}.
          </ThemedText>
        </View>
      </Screen>
    );
  }

  const pagePadding = readingPadding(fontScale);

  // A handful of chapters carry a Hebrew compound name Android cannot break
  // (lib/reading-break), so at the largest text sizes their type is pinned below
  // the reading floor by the column — no floor number fixes that, the column is
  // the constraint. Landscape nearly doubles the column, so when such a chapter
  // is capped below the floor in portrait, offer a quiet nudge to rotate; it
  // disappears the moment the wider column lifts the type back over the floor.
  const cappedAt = readingCeiling(width, fontScale, loaded.widestEm);
  const rotatedCeiling = readingCeiling(height, fontScale, loaded.widestEm);
  const suggestRotate =
    height > width && layout.verseSize >= cappedAt - 0.5 && cappedAt < READING_FLOOR && rotatedCeiling > cappedAt + 1;

  // Render at the BASE size and let the OS scale it, capped at verseMaxMultiplier
  // (the ceiling): React Native scales fontSize AND lineHeight by that multiplier,
  // same as the feed's VerseBlock. Passing the already-scaled verseSize here would
  // double-scale — at AX5 in landscape it ballooned the body to ~165pt and the
  // chapter rendered blank. layout.verseSize is still the true rendered size, used
  // for the rotate-hint test above.
  const lineHeight = Math.round(READING_FONT_SIZE * 1.5);
  const numberSize = Math.round(READING_FONT_SIZE * 0.58);
  const canPrev = chapter > 1;
  const canNext = loaded.chapters > 0 && chapter < loaded.chapters;
  const goTo = (n: number) => router.push({ pathname: '/read/[book]/[chapter]', params: { book, chapter: String(n) } });

  return (
    <Screen>
      {header}
      {suggestRotate ? (
        <ThemedText
          variant="semibold"
          style={[styles.rotateHint, { color: colors.textSecondary }]}>
          ↻  Rotate for larger text
        </ThemedText>
      ) : null}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.body, { paddingHorizontal: pagePadding, paddingBottom: insets.bottom + Spacing.seven }]}
        showsVerticalScrollIndicator={false}>
        <View style={[styles.column, { width: layout.textWidth }]}>
          {/* One flowing block so a screen reader reads the chapter as prose. */}
          <ThemedText
            variant="serif"
            accessibilityLabel={`${title}, ${translation}`}
            maxFontSizeMultiplier={layout.verseMaxMultiplier}
            style={{ fontSize: READING_FONT_SIZE, lineHeight, color: colors.text }}>
            {loaded.verses.map((v, i) => (
              <ThemedText key={v.verse} variant="serif" style={{ fontSize: READING_FONT_SIZE, lineHeight }}>
                {i > 0 ? ' ' : ''}
                <ThemedText
                  style={{
                    fontFamily: Fonts.sans,
                    fontSize: numberSize,
                    color: v.verse === focusVerse ? colors.gold : colors.textSecondary,
                  }}>
                  {v.verse}{' '}
                </ThemedText>
                {v.text}
              </ThemedText>
            ))}
          </ThemedText>
        </View>

        <View style={[styles.nav, { width: layout.textWidth, borderTopColor: colors.hairline }]}>
          <NavButton label="‹ Previous" disabled={!canPrev} onPress={() => goTo(chapter - 1)} text={colors.text} muted={colors.textSecondary} />
          <NavButton label="Next ›" disabled={!canNext} onPress={() => goTo(chapter + 1)} text={colors.text} muted={colors.textSecondary} alignEnd />
        </View>
      </ScrollView>
    </Screen>
  );
}

function NavButton({
  label,
  disabled,
  onPress,
  text,
  muted,
  alignEnd,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  text: string;
  muted: string;
  alignEnd?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[styles.navButton, { alignItems: alignEnd ? 'flex-end' : 'flex-start' }]}>
      <ThemedText variant="semibold" style={{ fontSize: 15, color: disabled ? muted : text, opacity: disabled ? 0.4 : 1 }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.five,
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  back: { minWidth: 28 },
  backGlyph: { fontSize: 30, lineHeight: 30 },
  title: { flex: 1, textAlign: 'center', fontSize: 20 },
  translation: { minWidth: 28, textAlign: 'right', fontSize: 12, letterSpacing: 1 },
  rotateHint: { fontSize: 13, letterSpacing: 0.3, textAlign: 'center', paddingTop: Spacing.three, paddingHorizontal: Spacing.five },
  scroll: { flex: 1 },
  body: { paddingTop: Spacing.five, alignItems: 'center' },
  column: { maxWidth: '100%' },
  message: { flex: 1, padding: Spacing.five, alignItems: 'center', justifyContent: 'center' },
  messageText: { fontSize: 18, lineHeight: 26, textAlign: 'center' },
  nav: {
    flexDirection: 'row',
    maxWidth: '100%',
    marginTop: Spacing.seven,
    paddingTop: Spacing.four,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  navButton: { flex: 1 },
});
