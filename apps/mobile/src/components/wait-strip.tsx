import type { Leg } from "@twc/contracts";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { modeIcon } from "@/components/icon";
import { LineStrip } from "@/components/line-strip";
import { ThemedText } from "@/components/themed-text";
import { useLocale, useNow, useRoute } from "@/lib/hooks";
import { legColor } from "@/lib/modes";

/**
 * While the rider waits (docs/design/feedback, idea 2): the stops the vehicle comes through and the
 * vehicle itself, moving only when the live data moves it, the way that vehicle moves (LineStrip).
 * Says whether its place is live or from the timetable, and the bus's plate to check it by.
 */
export function WaitStrip({ leg, departAt }: { leg: Leg; departAt?: number }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow(5000);
  const stopId = leg.from.stopId;
  const rider = useMemo((): Record<string, string> => (stopId ? { stop: stopId } : {}), [stopId]);
  const q = useRoute(leg.route?.id, rider);
  const route = q.data?.route.id === leg.route?.id ? q.data : undefined;
  if (!route || route.you === undefined) return null;
  const you = route.you;
  const from = Math.max(0, you - 3);
  const names = route.stops.slice(from, you + 2).map((s) => (locale !== "zh-TW" && s.nameEn) || s.name);
  // The vehicle being waited for: the nearest one still before the rider's stop.
  const coming = route.vehicles.filter((v) => v.progress <= you + 0.05).sort((a, b) => b.progress - a.progress)[0];
  const minutes = departAt !== undefined ? Math.max(0, Math.round((departAt - now) / 60_000)) : undefined;
  const label =
    minutes === undefined ? "" : minutes === 0 ? t("realtime.arriving") : `${minutes} ${t("common.minUnit")}`;
  const vehicles =
    coming && coming.progress >= from - 0.45 ? [{ id: coming.id, at: coming.progress - from, label }] : [];
  return (
    <View style={styles.wrap}>
      <LineStrip
        stops={names}
        you={you - from}
        color={legColor(leg.mode, leg.route?.color)}
        vehicles={vehicles}
        icon={modeIcon(leg.mode, leg.route?.id)}
        youLabel={t("line.you")}
        accessibilityLabel={[label, coming && (coming.live ? t("realtime.live") : t("vehicle.scheduled"))]
          .filter(Boolean)
          .join(", ")}
      />
      {coming && (
        <ThemedText type="caption" themeColor="textSecondary">
          {[
            coming.plate && t("vehicle.plate", { plate: coming.plate }),
            coming.live ? t("realtime.live") : t("vehicle.scheduled"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: 2, paddingHorizontal: 16 } });
