import { MAX_VIAS } from "@twc/contracts";
import { TPASS_PASSES } from "@twc/fares";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Footer, PrimaryButton, ScreenHeader, Stepper } from "@/components/form";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, IconButton, Row, Segmented } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { useCurrentPosition, useLocale } from "@/lib/hooks";
import { addStopOrPro } from "@/lib/pro";
import { type DraftVia, draftToRequest, FREE_STOPS, type PlaceTarget, useDraft, useSettings } from "@/lib/store";
import { toTaipeiIso } from "@/lib/time";

type When = "now" | "depart" | "arrive";

/**
 * The day as a line: each place sits on one ink line, like a stop on a metro map. A ring for where
 * you start, an ink dot where you end; stays sit on the line as ink blocks.
 */
function OnLine({
  node,
  above,
  below,
  children,
}: {
  node: "start" | "stay" | "add" | "end";
  above: boolean;
  below: boolean;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.lineRow}>
      <View style={styles.lineCol} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.lineSeg, above && { backgroundColor: theme.tint }]} />
        {node === "start" && (
          <View style={[styles.ring, { borderColor: theme.tint, backgroundColor: theme.surface }]} />
        )}
        {node === "end" && (
          <View style={[styles.endDot, { backgroundColor: theme.tint, borderColor: theme.surface }]} />
        )}
        {node === "add" && <Icon name="plus" size={22} color={theme.tint} />}
        <View style={[styles.lineSeg, below && { backgroundColor: theme.tint }]} />
      </View>
      <View style={styles.flex}>{children}</View>
    </View>
  );
}

/** One place on the trip card: a small label above the place's name. */
function PlaceField({
  label,
  value,
  placeholder,
  icon,
  onPress,
  last,
}: {
  label: string;
  value?: string;
  placeholder: string;
  icon?: "locate";
  onPress: () => void;
  last?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? placeholder}`}
      style={({ pressed }) => [
        styles.place,
        !last && { borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
        pressed && { opacity: 0.6 },
      ]}
    >
      <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
        {label}
      </ThemedText>
      <View style={styles.inline}>
        {icon && value && <Icon name={icon} size={16} color={theme.tint} />}
        <ThemedText
          type="headline"
          lang="zh"
          themeColor={value ? "text" : "textTertiary"}
          numberOfLines={2}
          style={styles.flexShrink}
        >
          {value ?? placeholder}
        </ThemedText>
      </View>
    </Pressable>
  );
}

/** A stop on a multi-stop day, as an ink block on the line: where, and how long to stay. */
function ViaField({ via, index, onPress }: { via: DraftVia; index: number; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const draft = useDraft();
  return (
    <View style={[styles.stayBlock, { backgroundColor: theme.tint }]}>
      <View style={styles.viaTop}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${t("plan.stopN", { n: index + 1 })}: ${via.place?.label ?? t("plan.addStop")}`}
          style={({ pressed }) => [styles.flex, pressed && { opacity: 0.6 }]}
        >
          <ThemedText type="caption" style={[styles.semibold, styles.onInkSoft]}>
            {t("plan.stopN", { n: index + 1 })}
          </ThemedText>
          <ThemedText type="headline" lang="zh" style={styles.onInk} numberOfLines={2}>
            {via.place?.label ?? t("plan.addStop")}
          </ThemedText>
        </Pressable>
        <Pressable
          onPress={() => draft.removeVia(index)}
          accessibilityRole="button"
          accessibilityLabel={t("plan.removeStop")}
          hitSlop={8}
          style={styles.remove}
        >
          <Icon name="close" size={22} color="#C9D4E5" />
        </Pressable>
      </View>
      <View style={styles.stay}>
        <ThemedText type="small" style={styles.onInkSoft}>
          {t("plan.stayFor")}
        </ThemedText>
        <ThemedText type="numCount" style={[styles.stayNumber, styles.onInk]}>
          {via.dwellMinutes}
        </ThemedText>
        <ThemedText type="small" style={[styles.bold, styles.onInk]}>
          {t("common.minUnit")}
        </ThemedText>
        <View style={styles.flex} />
        <Stepper
          minusLabel={`${t("plan.stayFor")} −15`}
          plusLabel={`${t("plan.stayFor")} +15`}
          onMinus={() => draft.setDwell(index, via.dwellMinutes - 15)}
          onPlus={() => draft.setDwell(index, via.dwellMinutes + 15)}
        />
      </View>
    </View>
  );
}

/** Plan a trip: the trip card (start, stops, destination), when to go, options, one button. */
export default function PlanScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const draft = useDraft();
  const tpassId = useSettings((s) => s.tpassId);
  const pass = TPASS_PASSES.find((p) => p.id === tpassId);
  const { pos } = useCurrentPosition();
  const current = pos ? { lat: pos.lat, lon: pos.lon, label: t("common.currentLocation") } : null;
  const request = draftToRequest(draft, current, { locale, tpassId });

  const pick = (target: PlaceTarget) => router.push({ pathname: "/search", params: { target } });
  const when: When = draft.time === null ? "now" : draft.arriveBy ? "arrive" : "depart";
  const setWhen = (w: When) => {
    if (w === "now") draft.setTime(null);
    else if (draft.time === null) draft.setTime(toTaipeiIso(new Date()));
    draft.setArriveBy(w === "arrive");
  };
  const shiftTime = (minutes: number) => {
    const base = draft.time ? Date.parse(draft.time) : Date.now();
    draft.setTime(toTaipeiIso(new Date(base + minutes * 60_000)));
  };

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={draft.vias.length > 0 ? t("plan.titleStops") : t("plan.title")} />
      <ScrollView contentContainerStyle={styles.content}>
        {draft.vias.length > 0 && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            {t("plan.lineHint")}
          </ThemedText>
        )}
        <View style={[styles.trip, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
          <View style={styles.flex}>
            <OnLine node="start" above={false} below>
              <PlaceField
                label={t("common.from")}
                value={draft.from?.label ?? t("common.currentLocation")}
                placeholder=""
                icon={draft.from ? undefined : "locate"}
                onPress={() => pick("from")}
                last
              />
            </OnLine>
            {draft.vias.map((via, i) => (
              <OnLine key={via.id} node="stay" above below>
                <ViaField via={via} index={i} onPress={() => pick(`via:${i}`)} />
              </OnLine>
            ))}
            {draft.vias.length < MAX_VIAS && (
              <OnLine node="add" above below>
                <Pressable
                  onPress={addStopOrPro}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.addStop,
                    { borderColor: theme.lineAhead },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <ThemedText type="smallBold" style={[styles.flex, styles.bold, { color: theme.brandOnTint }]}>
                    {t("plan.addStop")}
                  </ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
                    {draft.vias.length < FREE_STOPS
                      ? t("plan.stopsCount", { count: draft.vias.length, max: FREE_STOPS })
                      : "Pro"}
                  </ThemedText>
                </Pressable>
              </OnLine>
            )}
            <OnLine node="end" above below={false}>
              <PlaceField
                label={t("common.to")}
                value={draft.to?.label}
                placeholder={t("plan.toPlaceholder")}
                onPress={() => pick("to")}
                last
              />
            </OnLine>
          </View>
          <View style={styles.swap}>
            <IconButton icon="swap" onPress={draft.swap} accessibilityLabel={t("plan.swap")} />
          </View>
        </View>

        <Group header={t("plan.when")} plain>
          <Segmented<When>
            tall
            value={when}
            onChange={setWhen}
            options={[
              { value: "now", label: t("common.now") },
              { value: "depart", label: t("plan.departAt") },
              { value: "arrive", label: t("plan.arriveBy") },
            ]}
          />
          <View style={[styles.time, styles.timeGap, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
            <Icon name="clock" size={20} color={theme.onFill} />
            <ThemedText type="smallBold" style={{ color: theme.onFill }}>
              {t("plan.today")}
            </ThemedText>
            <ThemedText type="numCount" style={[styles.flex, styles.timeText]}>
              {formatTime(draft.time ?? new Date().toISOString(), locale)}
            </ThemedText>
            <Stepper
              minusLabel={t("plan.earlier")}
              plusLabel={t("plan.later")}
              onMinus={() => shiftTime(-15)}
              onPlus={() => shiftTime(15)}
            />
          </View>
        </Group>

        <Group header={t("plan.options")}>
          <Row
            first
            icon="bike"
            iconBg="#FFB400"
            iconColor="#1A1300"
            title={<ThemedText type="smallBold">{t("plan.useYouBike")}</ThemedText>}
            trailing={
              <Switch
                value={draft.bikeShare}
                onValueChange={draft.setBikeShare}
                trackColor={{ true: theme.tint, false: theme.fill }}
                thumbColor="#FFFFFF"
                accessibilityLabel={t("plan.useYouBike")}
              />
            }
          />
          <Row
            leading={
              <View style={[styles.tpassTile, { backgroundColor: theme.fill }]}>
                <ThemedText style={styles.tpassMark}>TPASS</ThemedText>
              </View>
            }
            title={
              <ThemedText type="smallBold" lang="zh">
                {pass ? pass.name.zh : t("tpass.none")}
              </ThemedText>
            }
            trailing={pass ? `NT$${pass.priceTwd}` : undefined}
            chevron
            onPress={() => router.push("/settings")}
          />
        </Group>
      </ScrollView>

      <Footer>
        <PrimaryButton
          title={t("plan.go")}
          icon="search"
          disabled={!request}
          onPress={() => {
            if (!request) return;
            draft.submit(request);
            router.push("/results");
          }}
        />
      </Footer>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  semibold: { fontWeight: 600 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  content: { padding: 16, paddingTop: 8, gap: 20 },
  trip: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 6,
    paddingLeft: 10,
    paddingRight: 8,
    borderRadius: 18,
    borderWidth: 1.5,
  },
  hint: { marginBottom: -12 },
  lineRow: { flexDirection: "row", gap: 10 },
  lineCol: { width: 22, alignItems: "center" },
  lineSeg: { flex: 1, width: 5 },
  ring: { width: 18, height: 18, borderRadius: 9, borderWidth: 4 },
  endDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 4 },
  place: { minHeight: 66, justifyContent: "center", gap: 2, paddingVertical: 8 },
  stayBlock: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, marginVertical: 6, gap: 6 },
  onInk: { color: "#FFFFFF" },
  onInkSoft: { color: "#C9D4E5" },
  viaTop: { flexDirection: "row", alignItems: "center" },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  stay: { flexDirection: "row", alignItems: "center", gap: 6 },
  stayNumber: { fontSize: 24, lineHeight: 28 },
  addStop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    marginVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  swap: { justifyContent: "center" },
  time: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 60,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  timeGap: { marginTop: 8 },
  timeText: { fontSize: 24, lineHeight: 28 },
  tpassTile: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  tpassMark: { fontSize: 8, lineHeight: 10, fontWeight: 900, fontStyle: "italic", color: "#0E1424" },
});
