/**
 * Links from outside the app (bibleapp://…), before Expo Router follows them.
 *
 * Android rebuilds the app's screens when the system text or display size changes,
 * and hands them the link that launched the app again. The JavaScript runtime
 * survives that, so a launch link already followed is not followed a second time:
 * the reader would be thrown back to wherever that link pointed. They go to the
 * feed instead, which reopens at the passage they were on.
 */
let launchLinkFollowed = false;

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  if (!initial) return path;
  if (launchLinkFollowed) return '/';
  launchLinkFollowed = true;
  return path;
}

/** Tests only: a fresh launch. */
export function resetLaunchLinkForTests() {
  launchLinkFollowed = false;
}
