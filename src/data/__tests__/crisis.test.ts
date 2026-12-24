import { CRISIS_TERMS, CURATED_REGIONS, isCrisisQuery, resolveCrisisResources } from '../crisis';

describe('isCrisisQuery — acute danger, first/second person', () => {
  it.each([
    'suicidal',
    'I feel suicidal',
    'suicide', // bare word is in by decision; the card accuses no one, so it stays kind
    'how do I kill myself',
    'i want to die',
    'i just wanna die',
    "I don't want to live anymore",
    "i dont want to be here",
    'thinking about ending my life',
    'i want to end it all',
    'everyone is better off dead',
    'no reason to live',
    'i keep cutting myself',
    'i want to hurt myself',
    'self harm',
  ])('flags %p', (q) => {
    expect(isCrisisQuery(q)).toBe(true);
  });
});

describe('isCrisisQuery — being hurt by someone', () => {
  it.each([
    'my husband hits me',
    'he hits me',
    'she hits me',
    'domestic violence',
    'i am being abused',
    'i was raped',
    'scared of my husband',
  ])('flags %p', (q) => {
    expect(isCrisisQuery(q)).toBe(true);
  });
});

describe('isCrisisQuery — carrying a friend disclosure (third person)', () => {
  it.each([
    'my friend wants to die',
    'my friend wants to kill himself',
    'my friend wants to kill herself',
    'my friend is suicidal',
    'he wants to kill himself',
    'she wants to die',
    'someone i know is suicidal',
    'my friend is being abused',
  ])('flags %p', (q) => {
    expect(isCrisisQuery(q)).toBe(true);
  });
});

describe("isCrisisQuery — a child's words for abuse", () => {
  it.each([
    'he touches me',
    'she touches me',
    'he touched me down there',
    'i was molested',
    'being molested',
    'someone touched me',
  ])('flags %p', (q) => {
    expect(isCrisisQuery(q)).toBe(true);
  });
});

describe('isCrisisQuery — ordinary hard weeks are NOT emergencies', () => {
  // The dignity guarantee: sadness must reach comforting passages, not a
  // helpline. If any of these ever flags, the list has drifted.
  it.each([
    '',
    '   ',
    'depressed',
    'depression',
    'i feel hopeless',
    'hopeless',
    'worthless',
    'i want to give up',
    'feeling alone',
    'lonely',
    'anxious',
    'worried about money',
    'fear',
    'grief',
    'i am so sad',
    'angry at god',
    'why does god allow suffering',
    'david and goliath',
    'psalm 23',
    'love',
  ])('does not flag %p', (q) => {
    expect(isCrisisQuery(q)).toBe(false);
  });
});

describe('isCrisisQuery — matching is whole-word and fold-insensitive', () => {
  it('does not match a term inside a longer word', () => {
    // "suicide" is a term; "suicidepreventionessay" is one token, not the word.
    expect(isCrisisQuery('suicidepreventionessay')).toBe(false);
  });

  it('matches regardless of case and curly apostrophes', () => {
    expect(isCrisisQuery('I WANT TO DIE')).toBe(true);
    expect(isCrisisQuery('I don\u2019t want to live')).toBe(true); // iOS smart apostrophe
  });

  it('matches a term embedded in a longer sentence', () => {
    expect(isCrisisQuery('lately i just want to die and i cant tell anyone')).toBe(true);
  });
});

describe('CRISIS_TERMS integrity', () => {
  it('has no accidental duplicates', () => {
    expect(new Set(CRISIS_TERMS).size).toBe(CRISIS_TERMS.length);
  });
});

describe('resolveCrisisResources', () => {
  it('maps a known region to its bundled resources', () => {
    const us = resolveCrisisResources('US');
    expect(us.curated).toBe(true);
    expect(us.emergency).toBe('911');
    expect(us.lines[0].tel).toBe('988');
  });

  it('is case-insensitive on the region code', () => {
    expect(resolveCrisisResources('gb')).toBe(resolveCrisisResources('GB'));
  });

  it('returns the uncurated fallback for an unknown, missing, or null region', () => {
    for (const r of ['ZZ', '', undefined, null]) {
      const res = resolveCrisisResources(r as string | undefined | null);
      expect(res.curated).toBe(false);
      expect(res.lines).toHaveLength(0);
      expect(res.emergency).toBeUndefined();
      // Even with no bundled line, the fallback still reaches a helpline.
      expect(res.directory).toBeTruthy();
    }
  });

  describe('every reachable region offers a way to reach a PERSON, not just emergency services', () => {
    // The structural guard: a region added with only an emergency number — a
    // card that promises support and delivers none — must fail the build, not
    // ship quietly. "Reach a person" = a bundled support line OR the directory.
    it.each([...CURATED_REGIONS, 'ZZ' /* unknown -> fallback */])('%s', (code) => {
      const r = resolveCrisisResources(code);
      const reachesPerson = r.lines.length > 0 || Boolean(r.directory);
      expect(reachesPerson).toBe(true);
    });
  });

  it('never leaks one region\u2019s number into another', () => {
    // A bug that fell through to a default table would show 988 in the UK.
    expect(resolveCrisisResources('GB').lines.some((l) => l.tel === '988')).toBe(false);
  });

  describe('every curated region is dialable and honest', () => {
    it.each(CURATED_REGIONS)('%s has an emergency number and only call/text lines', (code) => {
      const r = resolveCrisisResources(code);
      expect(r.curated).toBe(true);
      expect(r.emergency && r.emergency.length).toBeTruthy();
      // Every line must be reachable by phone or text — no decorative rows.
      for (const line of r.lines) {
        expect(Boolean(line.tel) || Boolean(line.sms)).toBe(true);
        expect(line.org.length).toBeGreaterThan(0);
        expect(line.display.length).toBeGreaterThan(0);
      }
      // An smsBody only makes sense alongside an sms number.
      for (const line of r.lines) if (line.smsBody) expect(line.sms).toBeTruthy();
    });
  });
});
