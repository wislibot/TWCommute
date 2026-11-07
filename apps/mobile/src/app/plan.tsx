import { MAX_VIAS } from "@twc/contracts";
import { TPASS_PASSES } from "@twc/fares";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Footer, PrimaryButton, ScreenHeader, Stepper } from "@/components/form";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, IconButton, Row, Segmented } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { useCurrentPosition, useLocale } from "@/lib/hooks";
import { type DraftVia, draftToRequest, type PlaceTarget, useDraft, useSettings } from "@/lib/store";
import { toTaipeiIso } from "@/lib/time";

type When = "now" | "depart" | "arrive";

/** The rail down the trip card: a ring for the start, a dotted line, a dot for the destination. */
function TripRail() {
  const theme = useTheme();
  return (
    <View style={styles.rail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.ring, { borderColor: theme.tint }]} />
      <View style={[styles.dashes, { borderColor: theme.textTertiary }]} />
      <View style={[styles.dot, { backgroundColor: theme.tint }]} />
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

/** A stop on a multi-stop day: where, and how long to stay there. */
function ViaField({ via, index, onPress }: { via: DraftVia; index: number; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const draft = useDraft();
  return (
    <View style={[styles.via, { borderBottomColor: theme.border }]}>
      <View style={styles.viaTop}>
        <View style={styles.flex}>
          <PlaceField
            label={t("plan.stopN", { n: index + 1 })}
            value={via.place?.label}
            placeholder={t("plan.addStop")}
            onPress={onPress}
            last
          />
        </View>
        <Pressable
          onPress={() => draft.removeVia(index)}
          accessibilityRole="button"
          accessibilityLabel={t("plan.removeStop")}
          hitSlop={8}
          style={styles.remove}
        >
          <Icon name="close" size={22} color={theme.textTertiary} />
        </Pressable>
      </View>
      <View style={styles.stay}>
        <ThemedText type="small" themeColor="textSecondary">
          {t("plan.stayFor")}
        </ThemedText>
        <ThemedText type="numCount" style={styles.stayNumber}>
          {via.dwellMinutes}
        </ThemedText>
        <ThemedText type="small" style={styles.bold}>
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
        <View
          style={[
            styles.trip,
            { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
          ]}
        >
          <TripRail />
          <View style={styles.flex}>
            <PlaceField
              label={t("common.from")}
              value={draft.from?.label ?? t("common.currentLocation")}
              placeholder=""
              icon={draft.from ? undefined : "locate"}
              onPress={() => pick("from")}
            />
            {draft.vias.map((via, i) => (
              <ViaField key={via.id} via={via} index={i} onPress={() => pick(`via:${i}`)} />
            ))}
            {draft.vias.length < MAX_VIAS && (
              <Pressable
                onPress={draft.addVia}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.addStop,
                  { borderBottomColor: theme.border },
                  pressed && { opacity: 0.6 },
                ]}
              >
                <Icon name="plus" size={20} color={theme.brandOnTint} />
                <ThemedText type="smallBold" style={[styles.flex, styles.bold, { color: theme.brandOnTint }]}>
                  {t("plan.addStop")}
                </ThemedText>
                <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
                  {t("plan.stopsCount", { count: draft.vias.length, max: MAX_VIAS })}
                </ThemedText>
              </Pressable>
            )}
            <PlaceField
              label={t("common.to")}
              value={draft.to?.label}
              placeholder={t("plan.toPlaceholder")}
              onPress={() => pick("to")}
              last
            />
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
    gap: 12,
    paddingVertical: 4,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: Radii.hero,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  rail: { width: 14, alignItems: "center", paddingVertical: 30 },
  dashes: { flex: 1, width: 0, marginVertical: 4, borderLeftWidth: 2, borderStyle: "dotted", opacity: 0.5 },
  ring: { width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  place: { minHeight: 70, justifyContent: "center", gap: 2, paddingVertical: 8 },
  via: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 8 },
  viaTop: { flexDirection: "row", alignItems: "center" },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  stay: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  stayNumber: { fontSize: 24, lineHeight: 28 },
  addStop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    borderRadius: Radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timeGap: { marginTop: 8 },
  timeText: { fontSize: 24, lineHeight: 28 },
  tpassTile: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  tpassMark: { fontSize: 8, lineHeight: 10, fontWeight: 900, fontStyle: "italic", color: "#0E1424" },
});
