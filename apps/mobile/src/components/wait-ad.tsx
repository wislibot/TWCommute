import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, Platform, StyleSheet, Text, View } from "react-native";
import mobileAds, {
  MaxAdContentRating,
  NativeAdChoicesPlacement,
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  TestIds,
  useNativeAd,
} from "react-native-google-mobile-ads";
import Animated, { Easing, FadeIn, FadeOut, useReducedMotion, withTiming } from "react-native-reanimated";
import { useJourneySnapshot } from "@/components/journey-runner";
import { ThemedText } from "@/components/themed-text";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { distanceMeters } from "@/lib/geo";
import { useNow } from "@/lib/hooks";
import { legStart } from "@/lib/journey";
import { useJourney } from "@/lib/store";
import { nextWaitAd, WAIT_AD_START } from "@/lib/wait-ad";

// shortcut: Google's test ad unit in development; release builds show no ad until a real unit is set
// in EXPO_PUBLIC_ADMOB_NATIVE_IOS / _ANDROID (and the real app ids replace the test ones in app.json).
const AD_UNIT =
  (Platform.OS === "ios" ? process.env.EXPO_PUBLIC_ADMOB_NATIVE_IOS : process.env.EXPO_PUBLIC_ADMOB_NATIVE_ANDROID) ??
  (__DEV__ ? TestIds.NATIVE : null);
const REQUEST = { requestNonPersonalizedAdsOnly: true, adChoicesPlacement: NativeAdChoicesPlacement.TOP_RIGHT };

let started: Promise<unknown> | undefined;
/** The ad SDK starts the first time an ad is wanted, not at app launch. */
const startAds = () => {
  started ??= mobileAds()
    .setRequestConfiguration({ maxAdContentRating: MaxAdContentRating.PG })
    .then(() => mobileAds().initialize());
  return started;
};

/** Whether the waiting card's ad may show now (lib/wait-ad), for the ride the rider is waiting for. */
export function useWaitAd(): boolean {
  const state = useJourney((s) => s.state);
  const snap = useJourneySnapshot((s) => s.snap);
  const now = useNow(2_000);
  const [ad, setAd] = useState({ leg: -1, ...WAIT_AD_START });
  const p = state && snap?.legs[state.leg];
  const leg = state?.leg ?? -1;
  const fix = snap?.fix;
  const from = p?.leg.from;
  const leftMs = p ? (snap?.departAt ?? legStart(p.leg)) - now : 0;
  const meters = fix && from ? distanceMeters(fix, from) : null;
  const waiting = !!p && state?.stage === "wait" && !state.missed;

  useEffect(() => {
    setAd((prev) => ({
      leg,
      ...nextWaitAd(prev.leg === leg ? prev : WAIT_AD_START, {
        waiting,
        meters,
        speed: fix?.speed ?? null,
        leftMs,
        now,
      }),
    }));
  }, [leg, waiting, meters, fix?.speed, leftMs, now]);
  return ad.show && AD_UNIT !== null;
}

const EASE = Easing.bezier(0.23, 1, 0.32, 1);
/** Rises 12 px into place (Figma "Motion · waiting card"): strong ease-out in, a quicker fade out. */
const rise = () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 12 }] },
    animations: {
      opacity: withTiming(1, { duration: 280, easing: EASE }),
      transform: [{ translateY: withTiming(0, { duration: 280, easing: EASE }) }],
    },
  };
};
const leave = FadeOut.duration(140).easing(Easing.in(Easing.quad));

/**
 * "While you wait": one AdMob native ad, laid out like the app's own cards, with an "Ad" label and
 * the SDK's AdChoices icon in the top-right corner. Shows nothing until an ad has loaded, and
 * nothing on no fill.
 */
export function WaitAd({ onShown }: { onShown: (shown: boolean) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduced = useReducedMotion();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    startAds()
      .then(() => setReady(true))
      .catch(() => {});
  }, []);
  const { status, nativeAd } = useNativeAd({ adUnitId: AD_UNIT, requestOptions: REQUEST, autoLoad: ready });
  const loaded = status === "loaded";
  // biome-ignore lint/correctness/useExhaustiveDependencies: tells the screen when the ad appears and goes.
  useEffect(() => {
    onShown(loaded);
    return () => onShown(false);
  }, [loaded]);
  if (!loaded) return null;

  return (
    <Animated.View entering={reduced ? FadeIn.duration(200) : rise} exiting={leave} style={styles.slot}>
      <ThemedText type="caption" themeColor="textTertiary" style={styles.label}>
        {t("journey.whileYouWait")}
      </ThemedText>
      <NativeAdView
        nativeAd={nativeAd}
        style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}
      >
        {nativeAd.icon && (
          <NativeAsset assetType={NativeAssetType.ICON}>
            <Image source={{ uri: nativeAd.icon.url }} style={styles.icon} accessibilityIgnoresInvertColors />
          </NativeAsset>
        )}
        <View style={styles.text}>
          <View style={styles.row}>
            <View style={[styles.badge, { backgroundColor: theme.cautionBg }]}>
              <Text style={[styles.badgeText, { color: theme.cautionText }]}>{t("journey.ad")}</Text>
            </View>
            {nativeAd.advertiser && (
              <NativeAsset assetType={NativeAssetType.ADVERTISER}>
                <Text style={[styles.small, { color: theme.textSecondary }]} numberOfLines={1}>
                  {nativeAd.advertiser}
                </Text>
              </NativeAsset>
            )}
          </View>
          <NativeAsset assetType={NativeAssetType.HEADLINE}>
            <Text style={[styles.headline, { color: theme.text }]} numberOfLines={1}>
              {nativeAd.headline}
            </Text>
          </NativeAsset>
          {nativeAd.body ? (
            <NativeAsset assetType={NativeAssetType.BODY}>
              <Text style={[styles.small, { color: theme.textSecondary }]} numberOfLines={1}>
                {nativeAd.body}
              </Text>
            </NativeAsset>
          ) : null}
        </View>
        {nativeAd.callToAction ? (
          <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
            <Text style={[styles.cta, { color: theme.brandOnTint, borderColor: theme.brandOnTint }]}>
              {nativeAd.callToAction}
            </Text>
          </NativeAsset>
        ) : null}
      </NativeAdView>
      <ThemedText type="caption" themeColor="textTertiary">
        {t("journey.adNote")}
      </ThemedText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  slot: { gap: 8, marginBottom: 10, paddingHorizontal: 16 },
  label: { fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    paddingRight: 16,
    borderWidth: 1,
    borderRadius: Radii.card,
  },
  icon: { width: 44, height: 44, borderRadius: 11 },
  text: { flex: 1, gap: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  badge: { borderRadius: 5, paddingHorizontal: 5, paddingVertical: 2, minWidth: 15, minHeight: 15 },
  badgeText: { fontSize: 11, lineHeight: 13, fontWeight: 700 },
  small: { fontSize: 12, lineHeight: 15, flexShrink: 1 },
  headline: { fontSize: 14, lineHeight: 18, fontWeight: 700 },
  cta: {
    fontSize: 14,
    fontWeight: 700,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    overflow: "hidden",
  },
});
