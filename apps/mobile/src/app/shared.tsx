import { MAX_VIAS } from "@twc/contracts";
import { router } from "expo-router";
import { useIncomingShare } from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { PrimaryButton, ScreenHeader } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useTheme } from "@/hooks/use-theme";
import { useCurrentPosition, useLocale } from "@/lib/hooks";
import { readShare, type SharedPlace } from "@/lib/shared-place";
import { draftToRequest, useDraft, useSettings } from "@/lib/store";

/** How long to wait for a location fix before routing from the last known place instead. */
const FIX_WAIT_MS = 4000;

/**
 * A place shared into the app from Google Maps, Apple Maps or LINE: it becomes the destination and
 * the trip is planned from where the rider is, as if they had searched for it. A Google Maps route
 * with stops fills the whole day instead and opens it on the plan screen, where the rider sets how
 * long to stay at each stop (the route itself has no stay times). When the link has no coordinates,
 * they can drop the pin on the map instead.
 */
export default function SharedScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const { pos } = useCurrentPosition();
  const lastPosition = useSettings((s) => s.lastPosition);
  const tpassId = useSettings((s) => s.tpassId);
  const [place, setPlace] = useState<SharedPlace | null>(null);
  const [dropped, setDropped] = useState(0);
  const [failed, setFailed] = useState(false);
  const [waited, setWaited] = useState(false);
  const text = sharedPayloads.map((p) => p.value).join("\n");
  const routed = useRef(false);

  // Read the shared link once it arrives.
  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    readShare(text).then((trip) => {
      if (cancelled) return;
      clearSharedPayloads();
      if (!trip) return setFailed(true);
      const label = (p: SharedPlace) => ({ lat: p.lat, lon: p.lon, label: p.name ?? t("shared.place") });
      if (trip.from || trip.vias.length > 0) {
        // A route with stops: the whole day goes on the plan screen; too many stops are said first.
        routed.current = true;
        useDraft.getState().loadTrip(trip.from && label(trip.from), trip.vias.map(label), label(trip.to));
        if (trip.vias.length > MAX_VIAS) return setDropped(trip.vias.length - MAX_VIAS);
        return router.replace("/plan");
      }
      setPlace(trip.to);
      useDraft.getState().setPlace("to", label(trip.to));
    });
    return () => {
      cancelled = true;
    };
  }, [text, clearSharedPayloads, t]);

  useEffect(() => {
    const id = setTimeout(() => setWaited(true), FIX_WAIT_MS);
    return () => clearTimeout(id);
  }, []);

  // Then plan from here as soon as there is a "here": a fix, or after a short wait the last known place.
  useEffect(() => {
    if (!place || routed.current) return;
    const here = pos ?? (waited ? lastPosition : null);
    if (!here && !waited) return;
    routed.current = true;
    const draft = useDraft.getState();
    const request = here
      ? draftToRequest(draft, { ...here, label: t("common.currentLocation") }, { locale, tpassId })
      : null;
    if (!request) return router.replace("/plan");
    draft.submit(request);
    router.replace("/results");
  }, [place, pos, waited, lastPosition, locale, tpassId, t]);

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("shared.title")} />
      <View style={styles.body}>
        {dropped > 0 ? (
          <>
            <ThemedText type="subtitle">{t("shared.tooMany", { count: dropped, max: MAX_VIAS })}</ThemedText>
            <PrimaryButton title={t("shared.openDay")} icon="route" onPress={() => router.replace("/plan")} />
          </>
        ) : failed ? (
          <>
            <ThemedText type="subtitle">{t("shared.noPlace")}</ThemedText>
            <ThemedText themeColor="textSecondary">{t("shared.noPlaceHint")}</ThemedText>
            <PrimaryButton
              title={t("common.chooseOnMap")}
              icon="map"
              onPress={() => router.replace({ pathname: "/pick", params: { target: "to" } })}
            />
          </>
        ) : (
          <>
            <ActivityIndicator color={theme.textSecondary} />
            <ThemedText type="headline" lang="zh" style={styles.center}>
              {place ? t("shared.routing", { place: place.name ?? t("shared.place") }) : t("shared.finding")}
            </ThemedText>
          </>
        )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flex: 1, padding: 24, gap: 16, justifyContent: "center" },
  center: { textAlign: "center" },
});
