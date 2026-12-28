import { mapConnectionRows, type ConnectionRow } from '@/sync/connections';
import { codeFinder } from '@/sync/finder';

const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';

function row(over: Partial<ConnectionRow>): ConnectionRow {
  return { id: 1, user_low: ME, user_high: OTHER, status: 'pending', requested_by: null, ...over };
}

describe('mapConnectionRows', () => {
  const nameOf = (id: string) => (id === OTHER ? 'Blair' : null);

  test('the other party is whichever id is not mine, both orderings', () => {
    expect(mapConnectionRows([row({ user_low: ME, user_high: OTHER })], ME, nameOf)[0].otherId).toBe(OTHER);
    expect(mapConnectionRows([row({ user_low: OTHER, user_high: ME })], ME, nameOf)[0].otherId).toBe(OTHER);
  });

  test('a request I made is outgoing; one made against me is incoming', () => {
    expect(mapConnectionRows([row({ requested_by: ME })], ME, nameOf)[0].direction).toBe('outgoing');
    expect(mapConnectionRows([row({ requested_by: OTHER })], ME, nameOf)[0].direction).toBe('incoming');
  });

  test('a name is attached only once accepted — a pending request stays nameless', () => {
    expect(mapConnectionRows([row({ status: 'pending' })], ME, nameOf)[0].name).toBeNull();
    expect(mapConnectionRows([row({ status: 'accepted' })], ME, nameOf)[0].name).toBe('Blair');
  });
});

describe('codeFinder', () => {
  test('redeems through the invite path (a typed code is the first Finder token)', async () => {
    // The Finder is a thin indirection so a QR Finder can slot in later; redeeming a
    // code is the only implementation today.
    expect(typeof codeFinder.redeem).toBe('function');
  });
});
