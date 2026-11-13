/**
 * Links the system opens the app with. A share from another app (expo-sharing) arrives on the
 * "expo-sharing" host and goes to the screen that turns it into a trip.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (new URL(path).hostname === "expo-sharing") return "/shared";
  } catch {}
  return path;
}
