import { readingBreakUnits } from '@/lib/reading-break';

describe('readingBreakUnits', () => {
  it('splits on whitespace like the feed does', () => {
    expect(readingBreakUnits('The LORD is my shepherd')).toEqual(['The', 'LORD', 'is', 'my', 'shepherd']);
    expect(readingBreakUnits('  spaced   out ')).toEqual(['spaced', 'out']);
  });

  it('breaks after an em dash, keeping the dash on the left', () => {
    // Gate 2: verified to wrap on iOS and Android at the real size.
    expect(readingBreakUnits('Gederothaim)—fourteen')).toEqual(['Gederothaim)—', 'fourteen']);
    expect(readingBreakUnits('mountains—mountains')).toEqual(['mountains—', 'mountains']);
  });

  it('does NOT break at a hyphen-minus — Android wraps those mid-letter, not at the hyphen', () => {
    // The whole hyphenated name is one unbreakable run; the chapter is sized so
    // it fits whole, because Android will not break it at the hyphens.
    expect(readingBreakUnits('Maher-shalal-hash-baz.')).toEqual(['Maher-shalal-hash-baz.']);
    expect(readingBreakUnits('Pochereth-hazzebaim,')).toEqual(['Pochereth-hazzebaim,']);
  });

  it('does NOT break at an en dash either (left out until device-verified)', () => {
    expect(readingBreakUnits('1–9')).toEqual(['1–9']);
  });

  it('leaves a plain word, punctuation and all, as one run', () => {
    expect(readingBreakUnits('Nebuchadnezzar’s')).toEqual(['Nebuchadnezzar’s']);
    expect(readingBreakUnits('understanding,')).toEqual(['understanding,']);
    expect(readingBreakUnits('')).toEqual([]);
  });
});
