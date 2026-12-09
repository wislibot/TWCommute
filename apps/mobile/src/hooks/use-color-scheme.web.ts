import { useSyncExternalStore } from "react";
import { useColorScheme as useRNColorScheme } from "react-native";

const noSubscribe = () => () => {};

/**
 * To support static rendering, this value needs to be re-calculated on the client side for web
 */
export function useColorScheme() {
  // False while hydrating static HTML (the server's snapshot), true on the client after that.
  const hasHydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  const colorScheme = useRNColorScheme();

  if (hasHydrated) {
    return colorScheme;
  }

  return "light";
}
