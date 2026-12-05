import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { Segmented } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import {
  dayOffset,
  fromWheels,
  lastTime,
  MINUTE_STEP,
  opensOn,
  toWheels,
  turnDay,
  WHEEL_DAYS,
  type When,
} from "@/lib/when";

/** A wheel's row, and so the smallest thing on it a finger has to hit. */
const ROW = 48;

/**
 * A sheet over the routes that takes the screen until it is answered: what is behind is dimmed and
 * waits. A tap on the dimmed part, or Android's back, closes it without a change.
 */
export function ModalSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);
  return (
    <View style={styles.modal} accessibilityViewIsModal>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t("common.cancel")}
        style={styles.scrim}
      />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.sheet, borderColor: theme.cardEdge, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
        {children}
      </View>
    </View>
  );
}

/**
 * One wheel: a list that snaps a row at a time, the row in the middle is the value. A screen reader
 * gets one adjustable control that says its value and steps up and down, as a native picker does;
 * the rows themselves stay out of its way. A tap on the row above or below turns to it.
 */
function Wheel({
  label,
  items,
  index,
  onChange,
  flex,
}: {
  label: string;
  items: readonly string[];
  index: number;
  onChange: (index: number) => void;
  /** Take the room the other wheels leave (the day wheel); otherwise a fixed narrow column. */
  flex?: boolean;
}) {
  const list = useRef<ScrollView>(null);
  // The row under the middle while the wheel turns, so its text darkens as it arrives.
  const [shown, setShown] = useState(index);
  const at = useRef(index);
  const turnTo = (next: number, animated: boolean) => {
    const i = Math.max(0, Math.min(items.length - 1, next));
    at.current = i;
    setShown(i);
    list.current?.scrollTo({ y: i * ROW, animated });
    if (i !== index) onChange(i);
  };
  // A value set from outside (another tab) moves the wheel to it.
  useEffect(() => {
    if (index === at.current) return;
    at.current = index;
    setShown(index);
    list.current?.scrollTo({ y: index * ROW, animated: false });
  }, [index]);
  const settle = (y: number) => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round(y / ROW)));
    at.current = i;
    setShown(i);
    if (i !== index) onChange(i);
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: items[index] }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => turnTo(index + (e.nativeEvent.actionName === "increment" ? 1 : -1), true)}
      style={[styles.wheel, flex ? styles.flex : styles.narrow]}
    >
      <ScrollView
        ref={list}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        nestedScrollEnabled
        contentOffset={{ x: 0, y: index * ROW }}
        contentContainerStyle={styles.wheelRows}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.y / ROW);
          if (i !== shown && i >= 0 && i < items.length) setShown(i);
        }}
        onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e) => settle(e.nativeEvent.contentOffset.y)}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {items.map((item, i) => (
          <Pressable key={item} onPress={() => turnTo(i, true)} style={styles.row}>
            <ThemedText
              type={i === shown ? "headline" : "default"}
              themeColor={i === shown ? "text" : "textTertiary"}
              numberOfLines={1}
            >
              {item}
            </ThemedText>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/** The time chosen, in words for the button that opens the sheet. The day is named only when it is not today. */
export function useWhenWords(when: When, now: number): { label: string; day: string | null } {
  const { t } = useTranslation();
  const locale = useLocale();
  const days = when.kind === "depart" || when.kind === "arrive" ? dayOffset(when.time, now) : 0;
  const day =
    when.kind === "now" || days === 0
      ? null
      : days === 1
        ? t("plan.tomorrow")
        : new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone: "Asia/Taipei" }).format(
            Date.parse(when.time),
          );
  const label =
    when.kind === "now"
      ? t("results.leaveNow")
      : when.kind === "last"
        ? t("results.lastTrip")
        : `${t(when.kind === "arrive" ? "plan.arriveBy" : "plan.departAt")} ${formatTime(when.time, locale)}`;
  return { label, day };
}

const two = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, h) => two(h));
const MINUTES = Array.from({ length: 60 / MINUTE_STEP }, (_, m) => two(m * MINUTE_STEP));

/**
 * When to go, as Google Maps asks it, with less on it: Now, Depart at, Arrive by or Last, and for a
 * time three wheels (day, hour, minutes in fives). Now and Last need no wheel: a tap applies them.
 * Show routes applies a time; nothing is planned while the wheels turn.
 */
export function TimeSheet({
  value,
  now,
  onApply,
  onClose,
  applyLabel,
}: {
  value: When;
  now: number;
  onApply: (when: When) => void;
  onClose: () => void;
  /** What the button says where applying does not show routes (the planner form). Default: Show routes. */
  applyLabel?: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const [kind, setKind] = useState(value.kind);
  const [wheels, setWheels] = useState(() =>
    toWheels(value.kind === "depart" || value.kind === "arrive" ? value.time : opensOn("depart", now), now),
  );
  // The hour is still the one the wheels opened on: turning the day may then move it (lib/when turnDay).
  const [untouched, setUntouched] = useState(value.kind !== "depart" && value.kind !== "arrive");
  const days = Array.from({ length: WHEEL_DAYS }, (_, d) =>
    d === 0
      ? t("plan.today")
      : d === 1
        ? t("plan.tomorrow")
        : new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone: "Asia/Taipei" }).format(
            now + d * 86_400_000,
          ),
  );
  const timed = kind === "depart" || kind === "arrive";
  const pick = (next: When["kind"]) => {
    if (next === "now") return onApply({ kind: "now" });
    if (next === "last") return onApply({ kind: "last", time: lastTime(now) });
    // A time already on the wheels stays when the question changes; from Now or Last they open afresh.
    if (!timed) {
      setWheels(toWheels(opensOn(next, now), now));
      setUntouched(true);
    }
    setKind(next);
  };
  return (
    <ModalSheet onClose={onClose}>
      <Segmented<When["kind"]>
        tall
        value={kind}
        onChange={pick}
        options={[
          { value: "now", label: t("common.now") },
          { value: "depart", label: t("plan.departAt") },
          { value: "arrive", label: t("plan.arriveBy") },
          { value: "last", label: t("plan.last") },
        ]}
      />
      {timed ? (
        <View style={styles.wheels}>
          <View pointerEvents="none" style={[styles.band, { backgroundColor: theme.fill }]} />
          <Wheel
            flex
            label={t("plan.day")}
            items={days}
            index={wheels.day}
            onChange={(day) =>
              setWheels((w) => turnDay(w, day, kind === "arrive" ? "arrive" : "depart", untouched, now))
            }
          />
          <Wheel
            label={t("plan.hour")}
            items={HOURS}
            index={wheels.hour}
            onChange={(hour) => {
              setUntouched(false);
              setWheels((w) => ({ ...w, hour }));
            }}
          />
          <ThemedText type="headline" style={styles.colon}>
            :
          </ThemedText>
          <Wheel
            label={t("plan.minute")}
            items={MINUTES}
            index={wheels.minute}
            onChange={(minute) => {
              setUntouched(false);
              setWheels((w) => ({ ...w, minute }));
            }}
          />
        </View>
      ) : (
        <View style={[styles.wheels, styles.said]}>
          <ThemedText type="headline" themeColor="textSecondary" style={styles.center}>
            {t(kind === "last" ? "plan.lastTonight" : "plan.leavingNow")}
          </ThemedText>
        </View>
      )}
      <PrimaryButton
        title={applyLabel ?? t("results.showRoutes")}
        onPress={() =>
          timed
            ? onApply({ kind, time: fromWheels(wheels, now) })
            : onApply(kind === "last" ? { kind, time: lastTime(now) } : { kind: "now" })
        }
      />
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  modal: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, justifyContent: "flex-end", elevation: 30 },
  scrim: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(17, 24, 39, 0.5)" },
  sheet: {
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 12,
  },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, opacity: 0.35, marginBottom: 4 },
  wheels: { flexDirection: "row", alignItems: "center", height: ROW * 3, gap: 4 },
  said: { justifyContent: "center" },
  // Behind the middle row of all three wheels.
  band: { position: "absolute", left: 0, right: 0, top: ROW, height: ROW, borderRadius: 12 },
  wheel: { height: ROW * 3 },
  narrow: { width: 64 },
  wheelRows: { paddingVertical: ROW },
  row: { height: ROW, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  colon: { width: 8, textAlign: "center" },
});
