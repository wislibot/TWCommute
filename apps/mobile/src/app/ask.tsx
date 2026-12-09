import type { PlaceInput } from "@twc/contracts";
import { router } from "expo-router";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DaySentence } from "@/components/day-sentence";
import { DepartureRow } from "@/components/departure-row";
import { ScreenHeader } from "@/components/form";
import { Icon, type IconName } from "@/components/icon";
import { BikeCard, openBike } from "@/components/nearby";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { api, errorText } from "@/lib/api";
import { bboxAround, distanceMeters } from "@/lib/geo";
import { useBikes, useCurrentPosition, useDepartures, useLocale, useNow } from "@/lib/hooks";
import { MODE_COLORS } from "@/lib/modes";
import { DEFAULT_DWELL_MINUTES, draftToRequest, useDraft, useSettings } from "@/lib/store";
import { nextTime } from "@/lib/time";
import { parseTripIntent, type TripIntent } from "@/lib/trip-intent";
import { useVoice } from "@/lib/voice";

type Pos = { lat: number; lon: number };
/** What an answer shows: words, the day as an editable sentence, a stop's next rides, or bikes nearby. */
type Answer =
  | { kind: "text"; text: string }
  | { kind: "day"; said?: string; summary: string; example?: boolean }
  | { kind: "departures"; stopId: string; stop: string; route?: string | null }
  | { kind: "bikes"; at: Pos };
type Turn = { role: "user"; text: string } | { role: "assistant"; answer: Answer };
type Tile = "somewhere" | "rides" | "bikes" | "day";

// Japanese kanji for Taiwanese names, so 新竹駅 finds 新竹站 and 内湾 finds 內灣.
const KANJI: Record<string, string> = { 駅: "站", 学: "學", 鉄: "鐵", 内: "內", 国: "國", 湾: "灣" };
const asTaiwanese = (name: string) => name.replace(/[駅学鉄内国湾]/g, (c) => KANJI[c] ?? c);
const taipeiHour = () =>
  Number(new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Taipei" }).format());

/** Clear the planner for a new day (from here, nowhere yet, leaving now). */
function freshDay() {
  const d = useDraft.getState();
  d.setPlace("from", null);
  d.setPlace("to", null);
  for (let i = d.vias.length - 1; i >= 0; i--) d.removeVia(i);
  d.setTime(null);
  d.setArriveBy(false);
}

/**
 * Ask: plan by talking. Type or hold the mic, in any of the app's languages. The request is read on
 * the phone (lib/trip-intent, no model and nothing sent anywhere but our own place search), the
 * places are looked up, and the answer comes back as a card: a day as one sentence with blue words
 * to change, a stop's next rides, or the nearest YouBike. Home has four shortcuts and the last
 * questions to ask again.
 */
export default function AskScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { pos } = useCurrentPosition();
  const lastPosition = useSettings((s) => s.lastPosition);
  const recent = useSettings((s) => s.recentAsks);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const scroll = useRef<ScrollView>(null);

  const where = pos ?? lastPosition;
  const find = async (name: string): Promise<PlaceInput | null> => {
    for (const q of new Set([name, asTaiwanese(name)])) {
      const hit = (await api.search(q, locale, where)).results[0];
      if (hit)
        return { lat: hit.lat, lon: hit.lon, label: hit.name, ...(hit.kind === "place" ? {} : { stopId: hit.id }) };
    }
    return null;
  };

  const answer = async (it: TripIntent, said: string): Promise<Answer> => {
    const text = (s: string): Answer => ({ kind: "text", text: s });
    if (it.intent === "other") return text(t("ask.notTrip"));
    if (it.intent === "departures") {
      if (it.stop) {
        const stop = await find(it.stop);
        return stop?.stopId
          ? { kind: "departures", stopId: stop.stopId, stop: stop.label ?? it.stop, route: it.route }
          : text(t("ask.notFound", { q: it.stop }));
      }
      if (!where) return text(t("ask.noPosition"));
      const near = (await api.nearbyStops(where.lat, where.lon)).stops[0];
      return near
        ? { kind: "departures", stopId: near.id, stop: near.name, route: it.route }
        : text(t("ask.noStopsNear"));
    }
    const names = [it.from, ...it.vias.map((v) => v.place), it.to].filter((n): n is string => !!n);
    const found = await Promise.all(names.map(find));
    const missing = names.find((_, i) => !found[i]);
    if (missing) return text(t("ask.notFound", { q: missing }));
    const places = found as PlaceInput[];
    const from = it.from ? (places.shift() ?? null) : null;
    const to = places.pop() as PlaceInput;
    // Fill the planner: the sentence is the planner's draft, so every change shows up in both.
    const draft = useDraft.getState();
    draft.loadTrip(from, places, to);
    for (const [i, v] of it.vias.entries()) draft.setDwell(i, v.stay ?? DEFAULT_DWELL_MINUTES);
    draft.setTime(it.time ? nextTime(it.time, it.tomorrow) : null);
    draft.setArriveBy(it.time ? it.arrive_by : false);
    // Past the free stops the planner keeps the first ones, so the answer names only those.
    const kept = useDraft.getState().vias.map((v) => v.place?.label ?? "");
    const summary = [from?.label ?? t("common.currentLocation"), ...kept, to.label].join(" → ");
    return { kind: "day", said, summary };
  };

  const show = (next: Turn[]) => {
    setTurns(next);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };
  const send = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: q }];
    show(next);
    setText("");
    setFailure(null);
    setBusy(true);
    try {
      const a = await answer(parseTripIntent(q), q);
      show([...next, { role: "assistant", answer: a }]);
      const line = a.kind === "day" ? a.summary : a.kind === "departures" ? a.stop : a.kind === "text" ? a.text : "";
      useSettings.getState().addRecentAsk(q, line);
    } catch (err) {
      setFailure(t(errorText(err)));
    } finally {
      setBusy(false);
    }
  };
  const voice = useVoice(locale, send);

  const findRoutes = () => {
    const current = where ? { lat: where.lat, lon: where.lon, label: t("common.currentLocation") } : null;
    const routes = draftToRequest(useDraft.getState(), current, {
      locale,
      tpassId: useSettings.getState().tpassId,
    });
    if (!routes) return setFailure(t("ask.noPosition"));
    useDraft.getState().submit(routes);
    router.push("/results");
  };
  const startDay = (example: boolean) => {
    freshDay();
    show([...turns, { role: "assistant", answer: { kind: "day", summary: "", example } }]);
    if (!example) router.push({ pathname: "/search", params: { target: "to" } });
  };
  const tiles: Array<{ key: Tile; icon: IconName; bg: string; fg: string }> = [
    { key: "somewhere", icon: "search", bg: theme.tint, fg: "#FFFFFF" },
    { key: "rides", icon: "bus", bg: MODE_COLORS.BUS, fg: "#FFFFFF" },
    { key: "bikes", icon: "bike", bg: MODE_COLORS.BICYCLE, fg: "#111827" },
    { key: "day", icon: "route", bg: theme.text, fg: theme.background },
  ];
  // Kept out of `tiles`: the handlers reach the scroll ref, and the list is mapped during render.
  const pressTile = (key: Tile) => {
    if (key === "somewhere") startDay(false);
    else if (key === "rides") send(t("ask.prompt.rides"));
    else if (key === "bikes")
      show([
        ...turns,
        {
          role: "assistant",
          answer: where ? { kind: "bikes", at: where } : { kind: "text", text: t("ask.noPosition") },
        },
      ]);
    else startDay(true);
  };
  // Only the newest day is live (it is the planner's draft); older ones show what they were.
  let lastDay = -1;
  for (const [i, x] of turns.entries()) if (x.role === "assistant" && x.answer.kind === "day") lastDay = i;
  const last = turns[turns.length - 1];
  const hour = taipeiHour();

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("ask.title")} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {turns.length === 0 && (
            <>
              <View style={styles.hello}>
                <ThemedText style={styles.greeting}>
                  {t(hour < 12 ? "ask.morning" : hour < 18 ? "ask.afternoon" : "ask.evening")}
                </ThemedText>
                <ThemedText type="title" themeColor="onFill">
                  {t("ask.greeting")}
                </ThemedText>
                <ThemedText type="small" themeColor="textTertiary">
                  {t("ask.sub")}
                </ThemedText>
              </View>
              <View style={styles.tiles}>
                {tiles.map((s, i) => (
                  <Pressable
                    key={s.key}
                    onPress={() => pressTile(s.key)}
                    accessibilityRole="button"
                    style={({ pressed: down }) => [
                      styles.tile,
                      { backgroundColor: i === 0 ? theme.brandTint : theme.fill },
                      down && pressed,
                    ]}
                  >
                    <View style={[styles.tileIcon, { backgroundColor: s.bg }]}>
                      <Icon name={s.icon} size={16} color={s.fg} />
                    </View>
                    <View>
                      <ThemedText type="headline">{t(`ask.tile.${s.key}`)}</ThemedText>
                      <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
                        {t(`ask.tileSub.${s.key}`)}
                      </ThemedText>
                    </View>
                  </Pressable>
                ))}
              </View>
              {recent.length > 0 && (
                <>
                  <ThemedText type="label" themeColor="textTertiary" style={styles.section}>
                    {t("ask.recent")}
                  </ThemedText>
                  {recent.map((r) => (
                    <Card key={r.q} onPress={() => send(r.q)}>
                      <ThemedText type="footnote" themeColor="textTertiary" numberOfLines={2}>
                        “{r.q}”
                      </ThemedText>
                      {r.a ? (
                        <ThemedText type="smallBold" lang="zh" numberOfLines={2}>
                          {r.a}
                        </ThemedText>
                      ) : null}
                    </Card>
                  ))}
                </>
              )}
            </>
          )}
          {turns.map((turn, i) =>
            turn.role === "user" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: the conversation only grows at the end.
              <View key={i} style={[styles.mine, { backgroundColor: theme.tint }]}>
                <ThemedText type="smallBold" style={styles.onInk}>
                  {turn.text}
                </ThemedText>
              </View>
            ) : turn.answer.kind === "day" && i === lastDay ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: as above.
              <View key={i} style={styles.day}>
                <DaySentence onFind={findRoutes} />
                {turn.answer.example && (
                  <View style={[styles.sayIt, { backgroundColor: theme.fill }]}>
                    <View style={[styles.sayMic, { backgroundColor: theme.tint }]}>
                      <Icon name="mic" size={18} color="#FFFFFF" />
                    </View>
                    <View style={styles.flex}>
                      <ThemedText type="smallBold">{t("ask.day.sayIt")}</ThemedText>
                      <ThemedText type="footnote" themeColor="onFill">
                        “{t("ask.prompt.day")}”
                      </ThemedText>
                      <ThemedText type="caption" themeColor="textTertiary">
                        {t("ask.day.languages")}
                      </ThemedText>
                    </View>
                  </View>
                )}
              </View>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: as above.
              <AnswerView key={i} answer={turn.answer} />
            ),
          )}
          {busy && (
            <View style={styles.thinking}>
              <ActivityIndicator color={theme.textSecondary} />
              <ThemedText type="small" themeColor="textSecondary">
                {t("ask.thinking")}
              </ThemedText>
            </View>
          )}
          {failure && (
            <ThemedText type="small" style={{ color: theme.cautionBody }}>
              {failure}
            </ThemedText>
          )}
          {!busy && last?.role === "assistant" && <Suggestions answer={last.answer} onAsk={send} />}
        </ScrollView>

        <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
          <View style={[styles.field, { backgroundColor: theme.fill, borderColor: theme.cardEdge }]}>
            {voice.listening ? (
              <ThemedText type="default" style={styles.flex} numberOfLines={3}>
                {voice.heard || t("ask.listening")}
              </ThemedText>
            ) : (
              <View style={styles.flex}>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder={turns.length ? t("ask.followUp") : t("ask.placeholder")}
                  placeholderTextColor={theme.textSecondary}
                  style={[styles.input, { color: theme.text }]}
                  multiline
                  returnKeyType="send"
                  submitBehavior="submit"
                  onSubmitEditing={() => send(text)}
                  accessibilityLabel={t("ask.placeholder")}
                />
                {text === "" && (
                  <ThemedText type="caption" themeColor="textTertiary">
                    {t("ask.typeOrHold")}
                  </ThemedText>
                )}
              </View>
            )}
            {text.trim() !== "" && !voice.listening && (
              <Pressable
                onPress={() => send(text)}
                accessibilityRole="button"
                accessibilityLabel={t("ask.send")}
                style={[styles.send, { backgroundColor: theme.tint }]}
              >
                <Icon name="send" size={16} color="#FFFFFF" />
              </Pressable>
            )}
          </View>
          {voice.available && (
            <View style={styles.micCol}>
              <Pressable
                onPressIn={voice.start}
                onPressOut={voice.stop}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={t("ask.hold")}
                style={({ pressed: down }) => [
                  turns.length ? styles.micSmall : styles.mic,
                  { backgroundColor: voice.listening ? theme.urgent : theme.tint },
                  down && styles.micDown,
                ]}
              >
                <Icon name="mic" size={turns.length ? 24 : 28} color="#FFFFFF" />
              </Pressable>
              {(turns.length === 0 || voice.listening) && (
                <ThemedText type="caption" style={styles.bold}>
                  {voice.listening ? t("ask.listening") : t("ask.hold")}
                </ThemedText>
              )}
            </View>
          )}
        </View>
        {voice.error && (
          <ThemedText type="caption" style={[styles.voiceError, { color: theme.cautionBody }]}>
            {voice.error === "not-allowed" ? t("ask.micDenied") : t("ask.voiceFailed")}
          </ThemedText>
        )}
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

/** A white answer card with a small "Answer" label, tappable when it leads somewhere. */
function Card({ label, onPress, children }: { label?: string; onPress?: () => void; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed: down }) => [
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.cardEdge },
        down && pressed,
      ]}
    >
      {label && (
        <ThemedText type="label" themeColor="textTertiary">
          {label}
        </ThemedText>
      )}
      {children}
    </Pressable>
  );
}

function AnswerView({ answer }: { answer: Answer }) {
  const { t } = useTranslation();
  if (answer.kind === "departures") return <DeparturesAnswer {...answer} />;
  if (answer.kind === "bikes") return <BikesAnswer at={answer.at} />;
  return (
    <Card label={t("ask.answer")}>
      <ThemedText lang="zh">{answer.kind === "text" ? answer.text : answer.summary}</ThemedText>
    </Card>
  );
}

const plain = (s: string | null | undefined) => (s ?? "").replace(/\s/g, "").toLowerCase();

/** A stop's next three rides (of the route asked about, when there is one), live. */
function DeparturesAnswer({ stopId, stop, route }: { stopId: string; stop: string; route?: string | null }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const now = useNow();
  const board = useDepartures(stopId);
  const all = board.data?.departures ?? [];
  const ofRoute = route
    ? all.filter((d) => [d.routeShortName, d.routeShortNameEn].some((n) => plain(n) === plain(route)))
    : [];
  const deps = (ofRoute.length ? ofRoute : all).slice(0, 3);
  const open = () => router.push({ pathname: "/stop/[id]", params: { id: stopId } });
  return (
    <Card label={t("ask.answer")}>
      <ThemedText type="headline" lang="zh">
        {t("ask.departuresAt", { stop })}
      </ThemedText>
      {board.isLoading ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : deps.length ? (
        deps.map((d, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a short live list in time order.
          <DepartureRow key={i} dep={d} now={now} first={i === 0} onPress={open} />
        ))
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          {board.isError ? t(errorText(board.error)) : t("stop.noDepartures")}
        </ThemedText>
      )}
      <Pill label={t("ask.moreTimes")} onPress={open} />
    </Card>
  );
}

/** The two nearest YouBike stations, with bikes and free docks. */
function BikesAnswer({ at }: { at: Pos }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const bikes = useBikes(bboxAround(at, 0.006));
  const near = (bikes.data?.stations ?? [])
    .map((s) => ({ s, d: distanceMeters(at, s) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2);
  return (
    <Card label={t("ask.answer")}>
      {bikes.isLoading ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : near.length ? (
        near.map(({ s, d }) => <BikeCard key={s.id} station={s} distance={d} onPress={() => openBike(s)} />)
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          {bikes.isError ? t(errorText(bikes.error)) : t("ask.noBikes")}
        </ThemedText>
      )}
    </Card>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed: down }) => [styles.pill, { borderColor: theme.border }, down && pressed]}
    >
      <ThemedText type="label">{label}</ThemedText>
    </Pressable>
  );
}

/** Questions the reader can ask next, each one the parser understands. */
function Suggestions({ answer, onAsk }: { answer: Answer; onAsk: (q: string) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const asks =
    answer.kind === "departures"
      ? [t("ask.suggest.getThere", { stop: answer.stop }), t("ask.prompt.rides")]
      : answer.kind === "bikes" || answer.kind === "day"
        ? [t("ask.prompt.rides")]
        : [];
  const unique = [...new Set(asks)];
  if (!unique.length) return null;
  return (
    <View style={styles.suggest}>
      <ThemedText type="label" themeColor="textTertiary">
        {t("ask.mightAsk")}
      </ThemedText>
      {unique.map((q) => (
        <Pressable
          key={q}
          onPress={() => onAsk(q)}
          accessibilityRole="button"
          style={({ pressed: down }) => [styles.suggestion, { backgroundColor: theme.fill }, down && pressed]}
        >
          <ThemedText type="label" lang="zh">
            {q}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  content: { padding: 16, paddingTop: 4, gap: 12 },
  hello: { gap: 4, paddingBottom: 8 },
  greeting: { fontSize: 34, lineHeight: 41, fontWeight: 700 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: { flexBasis: "46%", flexGrow: 1, minHeight: 92, borderRadius: 18, padding: 16, gap: 8 },
  tileIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  section: { paddingTop: 10, letterSpacing: 0.6 },
  card: { borderRadius: 18, borderWidth: 1.5, padding: 16, gap: 8 },
  mine: { alignSelf: "flex-end", maxWidth: "80%", borderRadius: 18, borderBottomRightRadius: 6, padding: 14 },
  day: { gap: 16, paddingTop: 4 },
  sayIt: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, padding: 14 },
  sayMic: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pill: {
    alignSelf: "flex-start",
    minHeight: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  suggest: { gap: 8, alignItems: "flex-start", paddingTop: 4 },
  suggestion: { minHeight: 38, borderRadius: 19, paddingHorizontal: 16, justifyContent: "center" },
  thinking: { flexDirection: "row", alignItems: "center", gap: 10 },
  bar: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 16, paddingTop: 8 },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 64,
    borderRadius: 32,
    borderWidth: 1.5,
    paddingLeft: 22,
    paddingRight: 10,
    paddingVertical: 8,
    gap: 8,
  },
  input: { fontSize: 15, lineHeight: 20, maxHeight: 110, paddingVertical: 0, paddingHorizontal: 0 },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  micCol: { alignItems: "center", gap: 6 },
  mic: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  micSmall: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  micDown: { transform: [{ scale: 1.08 }] },
  voiceError: { paddingHorizontal: 16, paddingBottom: 8 },
});
