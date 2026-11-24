import { useEffect, useState } from "react";
import { IntroHome } from "@/components/home/intro";
import { startIntro, useIntro } from "@/lib/intro";
import { settingsLoaded, useSettings } from "@/lib/store";

/**
 * Home, in the arrangement the rider kept: the live map first, or their commute first. At first
 * launch, the intro runs on Home itself (lib/intro): try both looks, keep one, do a few real things.
 */
export default function HomeScreen() {
  const layout = useSettings((s) => s.homeLayout);
  const phase = useIntro((s) => s.phase);
  // Saved settings load a moment after launch: wait, or a rider who chose would see the intro again.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    settingsLoaded().then(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (loaded && layout === null && phase === "off") startIntro("map");
  }, [loaded, layout, phase]);
  if (!loaded || (layout === null && phase === "off")) return null;
  return <IntroHome layout={layout ?? "map"} />;
}
