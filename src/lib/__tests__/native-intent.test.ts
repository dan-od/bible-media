import { redirectSystemPath, resetLaunchLinkForTests } from '@/app/+native-intent';

// Android hands a rebuilt screen the launch link again (text or display size
// changed); Expo Router asks with initial: true each time.
beforeEach(() => resetLaunchLinkForTests());

it('follows the link that launched the app', () => {
  expect(redirectSystemPath({ path: 'bibleapp:///search', initial: true })).toBe('bibleapp:///search');
});

it('sends a replayed launch link to the feed instead of following it again', () => {
  redirectSystemPath({ path: 'bibleapp:///search', initial: true });
  expect(redirectSystemPath({ path: 'bibleapp:///search', initial: true })).toBe('/');
});

it('treats a plain launch (the root URL) as the launch link too', () => {
  redirectSystemPath({ path: 'bibleapp:///', initial: true });
  expect(redirectSystemPath({ path: 'bibleapp:///search', initial: true })).toBe('/');
});

it('always follows links that arrive while the app is running', () => {
  redirectSystemPath({ path: 'bibleapp:///', initial: true });
  expect(redirectSystemPath({ path: 'bibleapp:///search', initial: false })).toBe('bibleapp:///search');
  expect(redirectSystemPath({ path: 'bibleapp:///search', initial: false })).toBe('bibleapp:///search');
});
