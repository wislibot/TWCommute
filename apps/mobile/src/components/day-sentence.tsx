import { MAX_VIAS, type PlaceInput } from "@twc/contracts";
import { router } from "expo-router";
import { Fragment, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { PrimaryButton, Stepper } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { FilterChip, pressed, Segmented } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { addStopOrPro } from "@/lib/pro";
import { type PlaceTarget, useDraft } from "@/lib/store";
import { toTaipeiIso } from "@/lib/time";

// Marks a slot in a translated sentence, so t() can place a chip where each language wants it.
const MARK = "\u0001";
const slot = (name: string) => `${MARK}${name}${MARK}`;
type When = "now" | "depart" | "arrive";

/**
 * A day as one sentence the rider can read back and fix: "I leave [Hsinchu Station] at [13:42], go
 * to [Dihua Street] for [90 min], then …". Every blue word is the planner's draft; tapping a place
 * opens search, tapping a time or a stay opens its controls under the sentence.
 */
export function DaySentence({ onFind }: { onFind: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const locale = useLocale();
  const draft = useDraft();
  const [open, setOpen] = useState<string | null>(null);

  const pick = (target: PlaceTarget) => router.push({ pathname: "/search", params: { target } });
  const label = (p: PlaceInput | null, empty = t("plan.toPlaceholder")) => p?.label ?? empty;
  const stay = (m: number) =>
    m >= 60 && m % 60 === 0 ? `${m / 60} ${t("common.hourUnit")}` : `${m} ${t("common.minUnit")}`;
  const when: When = draft.time === null ? "now" : draft.arriveBy ? "arrive" : "depart";
  const time = draft.time ? formatTime(draft.time, locale) : t("common.now");
  const setWhen = (w: When) => {
    if (w === "now") draft.setTime(null);
    else if (draft.time === null) draft.setTime(toTaipeiIso(new Date()));
    draft.setArriveBy(w === "arrive");
  };
  const shiftTime = (minutes: number) => {
    const base = draft.time ? Date.parse(draft.time) : Date.now();
    draft.setTime(toTaipeiIso(new Date(base + minutes * 60_000)));
  };

  const chip = (key: string, text: string, onPress: () => void) => {
    const on = open === key;
    return (
      <Pressable
        key={key}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={({ pressed: down }) => [
          styles.chip,
          on
            ? { backgroundColor: theme.tint, borderColor: theme.tint }
            : { backgroundColor: theme.brandTint, borderColor: dark ? theme.inkSoft : "#93B4E8" },
          down && pressed,
        ]}
      >
        <ThemedText lang="zh" style={[styles.chipText, { color: on ? "#FFFFFF" : dark ? theme.text : theme.tint }]}>
          {text}
        </ThemedText>
      </Pressable>
    );
  };
  const toggle = (key: string) => setOpen((k) => (k === key ? null : key));
  const timeChip = chip("time", time, () => toggle("time"));

  // One clause per part of the day, each a translated sentence with chips in its slots.
  const clauses: Array<{ key: string; text: string; chips: Record<string, ReactElement> }> = [
    {
      key: "leave",
      text: t(`ask.day.${when === "depart" ? "leaveAt" : when === "now" ? "leaveNow" : "leave"}`, {
        from: slot("from"),
        time: slot("time"),
      }),
      chips: { from: chip("from", label(draft.from, t("common.currentLocation")), () => pick("from")), time: timeChip },
    },
    ...draft.vias.map((v, i) => ({
      key: v.id,
      text: t(i === 0 ? "ask.day.first" : "ask.day.next", { place: slot("place"), stay: slot("stay") }),
      chips: {
        place: chip(`place:${i}`, label(v.place), () => pick(`via:${i}`)),
        stay: chip(`stay:${i}`, stay(v.dwellMinutes), () => toggle(`stay:${i}`)),
      },
    })),
    {
      key: "end",
      text: t(`ask.day.${draft.vias.length ? "end" : "only"}${when === "arrive" ? "By" : ""}`, {
        to: slot("to"),
        time: slot("time"),
      }),
      chips: { to: chip("to", label(draft.to), () => pick("to")), time: timeChip },
    },
  ];
  // Words and chips in reading order; a comma or full stop stays on the line of what it follows.
  const pieces: ReactElement[] = [];
  for (const c of clauses)
    for (const [i, part] of c.text.split(MARK).entries()) {
      if (i % 2) {
        pieces.push(<Fragment key={`${c.key}-${part}`}>{c.chips[part]}</Fragment>);
        continue;
      }
      for (const [j, w] of part.split(/\s+/).filter(Boolean).entries()) {
        const word = (
          <ThemedText key={`${c.key}-${i}-${j}`} lang="zh" style={styles.word}>
            {w}
          </ThemedText>
        );
        const prev = pieces[pieces.length - 1];
        if (prev && j === 0 && /^\p{P}+$/u.test(w))
          pieces[pieces.length - 1] = (
            <View key={`${c.key}-${i}-${j}`} style={styles.together}>
              {prev}
              {word}
            </View>
          );
        else pieces.push(word);
      }
    }
  const stayIndex = open?.startsWith("stay:") ? Number(open.slice(5)) : -1;
  const via = draft.vias[stayIndex];

  return (
    <View style={styles.wrap}>
      <View>
        <ThemedText type="title">{t("ask.tile.day")}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t("ask.day.hint")}
        </ThemedText>
      </View>
      <View style={styles.sentence}>{pieces}</View>

      {open === "time" && (
        <View style={[styles.editor, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
          <Segmented
            options={[
              { value: "now", label: t("common.now") },
              { value: "depart", label: t("plan.departAt") },
              { value: "arrive", label: t("plan.arriveBy") },
            ]}
            value={when}
            onChange={setWhen}
          />
          {when !== "now" && (
            <View style={styles.editRow}>
              <ThemedText type="title3">{time}</ThemedText>
              <Stepper
                minusLabel={t("plan.earlier")}
                plusLabel={t("plan.later")}
                onMinus={() => shiftTime(-15)}
                onPlus={() => shiftTime(15)}
              />
            </View>
          )}
        </View>
      )}
      {via && (
        <View style={[styles.editor, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
          <View style={styles.editRow}>
            <ThemedText type="title3">
              {t("plan.stayFor")} {stay(via.dwellMinutes)}
            </ThemedText>
            <Stepper
              minusLabel={t("ask.day.less")}
              plusLabel={t("ask.day.more")}
              onMinus={() => draft.setDwell(stayIndex, via.dwellMinutes - 15)}
              onPlus={() => draft.setDwell(stayIndex, via.dwellMinutes + 15)}
            />
          </View>
          <Pressable
            onPress={() => {
              setOpen(null);
              draft.removeVia(stayIndex);
            }}
            accessibilityRole="button"
            hitSlop={8}
          >
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              {t("plan.removeStop")}
            </ThemedText>
          </Pressable>
        </View>
      )}

      {draft.vias.length < MAX_VIAS && (
        <Pressable
          onPress={() => {
            if (addStopOrPro()) pick(`via:${draft.vias.length}`);
          }}
          accessibilityRole="button"
          style={({ pressed: down }) => [styles.add, { borderColor: theme.tint }, down && pressed]}
        >
          <ThemedText type="smallBold" style={{ color: dark ? theme.text : theme.tint }}>
            ＋ {t("plan.addStop")}
          </ThemedText>
        </Pressable>
      )}
      <View style={styles.options}>
        <FilterChip label="YouBike" on={draft.bikeShare} onPress={() => draft.setBikeShare(!draft.bikeShare)} />
      </View>
      <PrimaryButton title={t("plan.go")} onPress={onFind} disabled={!draft.to} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  sentence: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: 14 },
  word: { fontSize: 22, lineHeight: 30, fontWeight: 700 },
  chip: { minHeight: 38, borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 9, justifyContent: "center" },
  chipText: { fontSize: 20, lineHeight: 26, fontWeight: 700 },
  together: { flexDirection: "row", alignItems: "center", gap: 4 },
  editor: { borderRadius: 16, borderWidth: 1.5, padding: 12, gap: 12 },
  editRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  add: {
    alignSelf: "flex-start",
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: "dashed",
    paddingHorizontal: 18,
    justifyContent: "center",
  },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
