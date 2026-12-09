import { useEffect, useLayoutEffect, useRef } from "react";
import type { View } from "react-native";
import { type Find, type Mission, registerFinder, type Spot } from "@/lib/intro";

/**
 * Tell the intro where a mission's target is, while `on`. `find` may change every render: the latest
 * one is used.
 */
export function useIntroFinder(mission: Mission, find: Find, on = true) {
  const latest = useRef(find);
  useLayoutEffect(() => {
    latest.current = find;
  });
  useEffect(() => (on ? registerFinder(mission, (waited) => latest.current(waited)) : undefined), [mission, on]);
}

/** A card as the target, with the finger on its button: attach `card` and `button` to them. */
export function useCardSpot(mission: Mission, on = true) {
  const card = useRef<View>(null);
  const button = useRef<View>(null);
  useIntroFinder(
    mission,
    async () => {
      const [c, b] = await Promise.all([measureSpot(card.current, 4, 28), measureSpot(button.current, 0)]);
      return c && b ? { ...c, finger: { x: b.x + b.w / 2, y: b.y + b.h / 2 } } : c;
    },
    on,
  );
  return { card, button };
}

/** Where a view is in the window, padded and rounded for the spotlight; null before it has a size. */
export function measureSpot(view: View | null, pad = 6, r = 20): Promise<Spot | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, w, h) =>
      resolve(w > 0 && h > 0 ? { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2, r } : null),
    );
  });
}
