import type { AskMessage, AskResponse } from "@twc/contracts";
import { router } from "expo-router";
import { useRef, useState } from "react";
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
import { ScreenHeader } from "@/components/form";
import { Icon, type IconName } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { ApiError, api, errorText } from "@/lib/api";
import { useCurrentPosition, useLocale } from "@/lib/hooks";
import { useDraft, useSettings } from "@/lib/store";
import { useVoice } from "@/lib/voice";

type Turn = AskMessage & { plan?: AskResponse["plan"] };

const SHORTCUTS: Array<{ key: "rides" | "day" | "somewhere"; icon: IconName }> = [
  { key: "rides", icon: "bus" },
  { key: "day", icon: "route" },
  { key: "somewhere", icon: "rail" },
];

/**
 * Ask: plan by talking. Type or hold the mic, in any of the app's languages; the server's planner
 * looks up stops, departures and routes, answers in a sentence or two, and offers the routes it
 * found. Follow-ups keep the conversation.
 */
export default function AskScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { pos } = useCurrentPosition();
  const lastPosition = useSettings((s) => s.lastPosition);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const scroll = useRef<ScrollView>(null);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: q }];
    setTurns(next);
    setText("");
    setFailure(null);
    setBusy(true);
    try {
      const where = pos ?? lastPosition;
      const res = await api.ask({
        messages: next.slice(-20).map(({ role, text }) => ({ role, text })),
        locale,
        ...(where ? { position: where } : {}),
      });
      setTurns([...next, { role: "assistant", text: res.reply, plan: res.plan }]);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : null;
      setFailure(
        status === 503 || status === 404 ? t("ask.unavailable") : status === 429 ? t("ask.busy") : t(errorText(err)),
      );
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  };
  const voice = useVoice(locale, send);

  const openRoutes = (plan: NonNullable<Turn["plan"]>) => {
    const draft = useDraft.getState();
    draft.setPlace("from", plan.from);
    draft.setPlace("to", plan.to);
    draft.submit(plan);
    router.push("/results");
  };

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("ask.title")} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {turns.length === 0 && (
            <>
              <ThemedText type="subtitle">{t("ask.greeting")}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t("ask.sub")}
              </ThemedText>
              <View style={styles.tiles}>
                {SHORTCUTS.map((s) => (
                  <Pressable
                    key={s.key}
                    onPress={() => send(t(`ask.prompt.${s.key}`))}
                    accessibilityRole="button"
                    style={({ pressed: down }) => [styles.tile, { backgroundColor: theme.fill }, down && pressed]}
                  >
                    <View style={[styles.tileIcon, { backgroundColor: theme.tint }]}>
                      <Icon name={s.icon} size={16} color="#FFFFFF" />
                    </View>
                    <ThemedText type="headline">{t(`ask.tile.${s.key}`)}</ThemedText>
                    <ThemedText type="caption" themeColor="textSecondary" numberOfLines={2}>
                      “{t(`ask.prompt.${s.key}`)}”
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {turns.map((turn, i) =>
            turn.role === "user" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: the conversation only grows at the end.
              <View key={i} style={[styles.mine, { backgroundColor: theme.tint }]}>
                <ThemedText style={styles.onInk}>{turn.text}</ThemedText>
              </View>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: as above.
              <View key={i} style={[styles.answer, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
                <ThemedText lang="zh">{turn.text}</ThemedText>
                {turn.plan && (
                  <Pressable
                    onPress={() => turn.plan && openRoutes(turn.plan)}
                    accessibilityRole="button"
                    style={({ pressed: down }) => [styles.go, { backgroundColor: theme.tint }, down && pressed]}
                  >
                    <ThemedText type="smallBold" style={styles.onInk}>
                      {t("ask.seeRoutes")}
                    </ThemedText>
                    <Icon name="arrow" size={16} color="#FFFFFF" />
                  </Pressable>
                )}
              </View>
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
        </ScrollView>

        <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
          <View style={[styles.field, { backgroundColor: theme.fill }]}>
            {voice.listening ? (
              <ThemedText type="default" style={styles.flex} numberOfLines={3}>
                {voice.heard || t("ask.listening")}
              </ThemedText>
            ) : (
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={t("ask.placeholder")}
                placeholderTextColor={theme.textTertiary}
                style={[styles.input, { color: theme.text }]}
                multiline
                returnKeyType="send"
                submitBehavior="submit"
                onSubmitEditing={() => send(text)}
                accessibilityLabel={t("ask.placeholder")}
              />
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
                  styles.mic,
                  { backgroundColor: voice.listening ? theme.urgent : theme.tint },
                  down && styles.micDown,
                ]}
              >
                <Icon name="mic" size={26} color="#FFFFFF" />
              </Pressable>
              <ThemedText type="caption" style={styles.bold}>
                {voice.listening ? t("ask.listening") : t("ask.hold")}
              </ThemedText>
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  content: { padding: 16, paddingTop: 4, gap: 12 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  tile: { flexBasis: "47%", flexGrow: 1, borderRadius: 18, padding: 14, gap: 6 },
  tileIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  mine: { alignSelf: "flex-end", maxWidth: "85%", borderRadius: 20, borderBottomRightRadius: 6, padding: 14 },
  answer: { alignSelf: "stretch", borderRadius: 18, borderWidth: 1.5, padding: 14, gap: 12 },
  go: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 18,
  },
  thinking: { flexDirection: "row", alignItems: "center", gap: 10 },
  bar: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 16, paddingTop: 8 },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 64,
    borderRadius: 32,
    paddingLeft: 20,
    paddingRight: 10,
    paddingVertical: 8,
    gap: 8,
  },
  input: { flex: 1, fontSize: 16, lineHeight: 22, maxHeight: 110, paddingVertical: 4 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  micCol: { alignItems: "center", gap: 4 },
  mic: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  micDown: { transform: [{ scale: 1.08 }] },
  voiceError: { paddingHorizontal: 16, paddingBottom: 8 },
});
