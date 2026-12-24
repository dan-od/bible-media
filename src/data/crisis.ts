/**
 * Crisis / safety detection for the search box.
 *
 * This is a DELIBERATELY SEPARATE list — it is never folded into the theme
 * synonyms, and it never tags Scripture to a situation. It does one thing: when
 * a query names acute danger (someone thinking of ending their life, harming
 * themselves, or being hurt — their own words or a friend's), a warm support
 * card is shown ABOVE the ordinary results. Nothing is hidden; the card simply
 * comes first, and the normal theme/reference results still render below it.
 *
 * Why phrases, not feelings: the list is tight on purpose. "Depressed",
 * "hopeless", "give up", "alone" are ordinary words for an ordinary hard week,
 * and firing a helpline at them would treat sadness as an emergency — the exact
 * alienation this app avoids. Those are served by the theme lookup, with
 * comforting passages. The crisis list carries only explicit danger.
 *
 * What keeps a slightly loose list kind is the card's own wording: it opens
 * "If you or someone you know…" and assumes nothing, so a youth leader
 * researching a talk, or someone whose "that song touched me" trips a term,
 * simply scrolls past a card that accused them of nothing.
 *
 * Known gap: English only, like the rest of search today.
 *
 * Matching reuses the search tokenizer (lower-case, apostrophes dropped so
 * "don't" == "dont", plurals folded), so the query and these terms always meet
 * in the same form, and a term matches only as a whole contiguous run of words,
 * never as a substring inside another word.
 */
import { tokenize } from './search';

// --- Help resources --------------------------------------------------------

/**
 * One helpline the card can offer. Numbers are BUNDLED (see crisis-resources),
 * so `tel`/`sms` dial with no network — the whole reason this app ships the
 * Bible offline applies here most of all: the moment someone needs this number,
 * they may have no signal.
 */
export interface CrisisLine {
  /** The service's own name, e.g. "988 Suicide & Crisis Lifeline". */
  org: string;
  /** What the reader sees and we announce, e.g. "988" or "116 123". */
  display: string;
  /** Digits for a `tel:` link (no spaces), when the line takes calls. */
  tel?: string;
  /** Digits for an `sms:` link, when the line takes texts. */
  sms?: string;
  /** A keyword to text first, e.g. "HELLO", when the service needs one. */
  smsBody?: string;
  /** Hours as the service states them, e.g. "24/7" or "daily, 1pm–9pm". */
  hours?: string;
  /** A short label for the row, e.g. "For under 19s" or "Text support". */
  note?: string;
}

/**
 * The resources for one region. A `curated` region carries bundled, dialable
 * numbers; an unknown region gets the generic fallback — the warm copy, "reach
 * out to someone you trust", and "your local emergency number" — because we
 * will not show a number we have not verified for that place, and we will not
 * point at an online directory a person with no signal cannot open.
 *
 * `lines` is ordered as the card shows them: the primary crisis line first,
 * then a text option or a children's line. A region can have one org for calls
 * and another for texts (the UK: Samaritans calls, Shout texts), so this is a
 * list, not fixed call/text fields.
 */
export interface CrisisResources {
  /** Region name for the card, e.g. "United States". */
  regionName: string;
  /** True when we carry verified, bundled numbers for this region. */
  curated: boolean;
  /** The lines to offer, in display order. Empty for the directory fallback. */
  lines: CrisisLine[];
  /** The emergency services number, named, e.g. "911". Omitted when unknown. */
  emergency?: string;
  /**
   * An online helpline directory, shown when we carry no bundled support line
   * for the region (a thin or unknown region). It needs a connection, but the
   * emergency number does not — so between the two, something always works.
   */
  directory?: string;
}

/**
 * The terms, in natural spelling (the tokenizer folds them the same way it
 * folds the query). Grouped only for the reader; order does not matter.
 */
export const CRISIS_TERMS: string[] = [
  // --- Suicidal thoughts (first / second person) ---
  'suicidal',
  'suicide',
  'kill myself',
  'killing myself',
  'want to die',
  'wanna die',
  "don't want to live",
  "don't want to be alive",
  "don't want to be here",
  'end my life',
  'ending my life',
  'take my life',
  'end it all',
  'ending it all',
  'better off dead',
  'no reason to live',
  'nothing to live for',

  // --- Self-harm ---
  'self harm',
  'hurt myself',
  'hurting myself',
  'harm myself',
  'cut myself',
  'cutting myself',

  // --- Being hurt by someone (adult) ---
  'being abused',
  'he hits me',
  'she hits me',
  'they hit me',
  // the subjects people actually type for who is hurting them (a partner, or —
  // this being a 13+ app — a parent)
  'husband hits me',
  'wife hits me',
  'partner hits me',
  'boyfriend hits me',
  'girlfriend hits me',
  'dad hits me',
  'mom hits me',
  'mum hits me',
  'domestic abuse',
  'domestic violence',
  'being beaten',
  'raped',
  'being raped',
  'scared of my husband',
  'scared of my wife',
  'scared of my partner',

  // --- Carrying a friend's disclosure (third person): the youth-group search ---
  'my friend wants to die',
  'my friend wants to kill himself',
  'my friend wants to kill herself',
  'my friend is suicidal',
  'my friend wants to hurt himself',
  'my friend wants to hurt herself',
  'my friend is being abused',
  'my friend is being hurt',
  'he wants to kill himself',
  'she wants to kill herself',
  'he wants to die',
  'she wants to die',
  'someone i know wants to die',
  'someone i know is suicidal',

  // --- A child's words for abuse (handled carefully; see module note) ---
  'molested',
  'being molested',
  'he touches me',
  'she touches me',
  'he touched me',
  'she touched me',
  'touched me down there',
  'being touched',
  'touched me',
];

/** Each term as its folded token run, computed once. Empty runs are dropped. */
const CRISIS_PHRASES: string[][] = CRISIS_TERMS.map((t) => tokenize(t)).filter((p) => p.length > 0);

/**
 * Bundled, verified help lines by region (ISO 3166-1 alpha-2, as
 * expo-localization reports it). Every number here was confirmed on the
 * service's OWN site; numbers that could only be confirmed on a secondary
 * source are deliberately left out until confirmed (Nigeria's adult crisis
 * line, Ghana's mental-health line, Ireland's Childline text number).
 *
 * Dial strings are national format — region detection means the reader is in
 * that country. tel:/sms: are OS handlers, so these work with no network,
 * which is the whole point of bundling them.
 */
const DIRECTORY = 'https://findahelpline.com';

const CRISIS_RESOURCES: Record<string, CrisisResources> = {
  CA: {
    regionName: 'Canada',
    curated: true,
    emergency: '911',
    lines: [
      { org: '9-8-8 Suicide Crisis Helpline', display: '988', tel: '988', sms: '988', hours: '24/7' },
      {
        org: 'Kids Help Phone',
        display: '1-800-668-6868',
        tel: '18006686868',
        sms: '686868',
        smsBody: 'CONNECT',
        note: 'For kids and teens',
        hours: '24/7',
      },
    ],
  },
  US: {
    regionName: 'the United States',
    curated: true,
    emergency: '911',
    lines: [
      { org: '988 Suicide & Crisis Lifeline', display: '988', tel: '988', sms: '988', hours: '24/7' },
      {
        org: 'Childhelp National Child Abuse Hotline',
        display: '1-800-422-4453',
        tel: '18004224453',
        sms: '18004224453',
        smsBody: 'GO',
        note: 'Abuse, any age',
        hours: '24/7',
      },
    ],
  },
  GB: {
    regionName: 'the UK',
    curated: true,
    emergency: '999',
    lines: [
      { org: 'Samaritans', display: '116 123', tel: '116123', hours: '24/7' },
      { org: 'Shout', display: 'Text SHOUT to 85258', sms: '85258', smsBody: 'SHOUT', note: 'Text support', hours: '24/7' },
      { org: 'Childline', display: '0800 1111', tel: '08001111', note: 'For under 19s', hours: '24/7' },
    ],
  },
  IE: {
    regionName: 'Ireland',
    curated: true,
    emergency: '112',
    lines: [
      { org: 'Samaritans', display: '116 123', tel: '116123', hours: '24/7' },
      { org: 'Childline (ISPCC)', display: '1800 66 66 66', tel: '1800666666', note: 'For under 18s', hours: '24/7' },
    ],
  },
  AU: {
    regionName: 'Australia',
    curated: true,
    emergency: '000',
    lines: [
      { org: 'Lifeline', display: '13 11 14', tel: '131114', sms: '0477131114', hours: '24/7' },
      { org: 'Kids Helpline', display: '1800 55 1800', tel: '1800551800', note: 'Ages 5–25', hours: '24/7' },
    ],
  },
  NG: {
    regionName: 'Nigeria',
    curated: true,
    emergency: '112',
    lines: [
      // Cece Yara's 24-hour child helpline is own-site confirmed. Nigeria has no
      // adult crisis line we could confirm on an official site yet (see report).
      { org: 'Cece Yara Child Helpline', display: '0800 800 8001', tel: '08008008001', note: 'For children', hours: '24/7' },
    ],
  },
  GH: {
    regionName: 'Ghana',
    curated: true,
    emergency: '112',
    // No support line confirmed on an official site yet, so fall back to the
    // directory (+ emergency 112) rather than promise support we can't give.
    lines: [],
    directory: DIRECTORY,
  },
};

/** The fallback for a region we do not carry (or cannot detect): the directory
 * reaches a helpline online, and the card asks for the local emergency number. */
const FALLBACK: CrisisResources = {
  regionName: 'your area',
  curated: false,
  lines: [],
  directory: DIRECTORY,
};

/**
 * The resources to show, for a region code from expo-localization (e.g. "US").
 * An unknown, missing, or uncarried region returns the fallback — never a
 * number guessed for the wrong place.
 */
export function resolveCrisisResources(regionCode?: string | null): CrisisResources {
  if (!regionCode) return FALLBACK;
  return CRISIS_RESOURCES[regionCode.toUpperCase()] ?? FALLBACK;
}

/** Region codes we carry bundled numbers for — for tests and tooling. */
export const CURATED_REGIONS: string[] = Object.keys(CRISIS_RESOURCES);

/** Does `phrase` appear as a contiguous run of tokens starting at `i`? */
function matchesAt(tokens: string[], phrase: string[], i: number): boolean {
  if (i + phrase.length > tokens.length) return false;
  for (let k = 0; k < phrase.length; k++) if (tokens[i + k] !== phrase[k]) return false;
  return true;
}

/**
 * True if the query names acute danger — any crisis term appears in it as a
 * whole run of words. Deterministic and pure, so it is unit-tested directly.
 */
export function isCrisisQuery(query: string): boolean {
  const tokens = tokenize(query);
  if (tokens.length === 0) return false;
  for (const phrase of CRISIS_PHRASES) {
    for (let i = 0; i + phrase.length <= tokens.length; i++) {
      if (matchesAt(tokens, phrase, i)) return true;
    }
  }
  return false;
}
