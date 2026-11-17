import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { CommuteHome } from "@/components/home/commute-home";
import { MapHome } from "@/components/home/map-home";
import { settingsLoaded, useSettings } from "@/lib/store";

/**
 * Home, in the arrangement the rider chose at first launch: the live map first, or their commute
 * first. Until they have chosen, the welcome asks how they ride.
 */
export default function HomeScreen() {
  const layout = useSettings((s) => s.homeLayout);
  // Saved settings load a moment after launch: wait, or a rider who chose would see the welcome again.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    settingsLoaded().then(() => setLoaded(true));
  }, []);
  if (!loaded) return null;
  if (layout === null) return <Redirect href="/welcome" />;
  return layout === "map" ? <MapHome /> : <CommuteHome />;
}
