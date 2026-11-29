import { useQueryClient } from "@tanstack/react-query";
import type { Locale } from "@twc/contracts";
import { TPASS_PASSES } from "@twc/fares";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton, ScreenHeader } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, IconTile, Row } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { normalizeServerUrl } from "@/lib/config";
import { findServers } from "@/lib/discover";
import { type Cue, cue } from "@/lib/feedback";
import { useLocale, usePinyin } from "@/lib/hooks";
import { startIntro } from "@/lib/intro";
import { type HomeLayout, useSettings } from "@/lib/store";

const LAYOUTS: HomeLayout[] = ["map", "commute"];

/** How Home opens (chosen at first launch), and its walkthrough again. Places live in the profile. */
function HomeSettings() {
  const { t } = useTranslation();
  const { homeLayout, setHomeLayout } = useSettings();
  const shown = homeLayout ?? "map";
  return (
    <Group header={t("settings.homeLayout")} footer={t("settings.homeLayoutHint")}>
      {LAYOUTS.map((l, i) => (
        <Row
          key={l}
          first={i === 0}
          title={t(`intro.${l}.title`)}
          subtitle={t(`intro.${l}.body`)}
          checked={homeLayout === l}
          onPress={() => setHomeLayout(l)}
        />
      ))}
      <Row
        title={t("settings.replay")}
        chevron
        onPress={() => {
          startIntro(shown);
          router.dismissTo("/");
        }}
      />
    </Group>
  );
}

/** Language names are shown in their own script so anyone can find theirs. */
const LANGUAGES: Array<{ value: Locale | null; label: string }> = [
  { value: null, label: "Auto" },
  { value: "zh-TW", label: "繁體中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
];

/** Pinyin over Chinese text, on or off, with a stop name showing the result. */
function DisplaySettings() {
  const { t } = useTranslation();
  const theme = useTheme();
  const pinyin = usePinyin();
  const setPinyin = useSettings((s) => s.setPinyin);
  return (
    <Group header={t("settings.display")} footer={t("settings.pinyinHint")}>
      <Row
        first
        title={t("settings.pinyin")}
        trailing={
          <Switch
            value={pinyin}
            onValueChange={setPinyin}
            trackColor={{ true: theme.tint, false: theme.fill }}
            thumbColor="#FFFFFF"
            accessibilityLabel={t("settings.pinyin")}
          />
        }
      />
      <View style={[styles.preview, { borderTopColor: theme.border }]}>
        <ThemedText type="caption" themeColor="textTertiary" style={styles.semibold}>
          {t("settings.preview")}
        </ThemedText>
        <View style={[styles.previewBox, { backgroundColor: theme.background }]}>
          <IconTile name="bus" size={30} bg="#0F7F40" fg="#FFFFFF" />
          <View style={styles.flexShrink}>
            <ThemedText type="headline" lang="zh" style={styles.previewName}>
              新竹轉運站
            </ThemedText>
            <ThemedText type="footnote" themeColor="textSecondary">
              Hsinchu Bus Station
            </ThemedText>
          </View>
        </View>
      </View>
    </Group>
  );
}

/** A sample of the trip's cues, a moment apart: starting, a bus and an MRT arriving, a YouBike. */
const SAMPLE: Cue[] = ["tapin", "arrive_bus", "arrive_mrt", "arrive_tra", "arrive_hsr", "bike_rent"];
function hearCues() {
  SAMPLE.forEach((c, i) => {
    setTimeout(() => cue(c), i * 1300);
  });
}

/** The trip's sounds and vibrations (lib/feedback), each on or off. */
function FeedbackSettings() {
  const { t } = useTranslation();
  const theme = useTheme();
  const sound = useSettings((s) => s.feedbackSound);
  const haptics = useSettings((s) => s.feedbackHaptics);
  const setFeedback = useSettings((s) => s.setFeedback);
  const toggle = (title: string, value: boolean, onChange: (v: boolean) => void, first?: boolean) => (
    <Row
      first={first}
      title={title}
      trailing={
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: theme.tint, false: theme.fill }}
          thumbColor="#FFFFFF"
          accessibilityLabel={title}
        />
      }
    />
  );
  return (
    <Group header={t("settings.feedback")} footer={t("settings.feedbackHint")}>
      {toggle(t("settings.sounds"), sound, (v) => setFeedback({ feedbackSound: v }), true)}
      {toggle(t("settings.haptics"), haptics, (v) => setFeedback({ feedbackHaptics: v }))}
      <Row title={t("settings.hearCues")} onPress={hearCues} />
    </Group>
  );
}

/**
 * Lift to look (lib/lift), and two ways to try it. Android only: only its sensor's axes are
 * checked on a phone.
 */
function LiftSettings() {
  const { t } = useTranslation();
  const theme = useTheme();
  const lift = useSettings((s) => s.lift);
  const buildings = useSettings((s) => s.liftBuildings);
  const tilt = useSettings((s) => s.liftTilt);
  const setLift = useSettings((s) => s.setLift);
  if (Platform.OS !== "android") return null;
  const rows: [string, boolean, (v: boolean) => void][] = [[t("settings.lift"), lift, (v) => setLift({ lift: v })]];
  if (lift)
    rows.push(
      [t("settings.liftBuildings"), buildings, (v) => setLift({ liftBuildings: v })],
      [t("settings.liftTilt"), tilt, (v) => setLift({ liftTilt: v })],
    );
  return (
    <Group header={t("settings.walking")} footer={t("settings.liftHint")}>
      {rows.map(([title, value, onChange], i) => (
        <Row
          key={title}
          first={i === 0}
          title={title}
          trailing={
            <Switch
              value={value}
              onValueChange={onChange}
              trackColor={{ true: theme.tint, false: theme.fill }}
              thumbColor="#FFFFFF"
              accessibilityLabel={title}
            />
          }
        />
      ))}
    </Group>
  );
}

/** Where the app's backend runs, e.g. a computer on the same Wi-Fi (docs/TRY_IT.md). */
function ServerSettings() {
  const { t } = useTranslation();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const { apiUrl, setApiUrl, apiToken, setApiToken } = useSettings();
  const [text, setText] = useState(apiUrl ?? "");
  const [key, setKey] = useState(apiToken ?? "");
  const [status, setStatus] = useState<"saved" | "invalid" | null>(null);
  // null: not searched; undefined: searching; else the servers found.
  const [found, setFound] = useState<string[] | null | undefined>(null);

  const save = (address = text) => {
    const url = normalizeServerUrl(address);
    if (url === undefined) {
      setStatus("invalid");
      return;
    }
    setApiUrl(url);
    setApiToken(key.trim() || null);
    setText(url ?? "");
    setStatus("saved");
    // Answers (and errors) from the old server no longer apply.
    queryClient.resetQueries();
  };

  const find = async () => {
    setFound(undefined);
    setFound(await findServers().catch(() => []));
  };

  const field = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder: string,
    secret?: boolean,
  ) => (
    <View style={styles.field}>
      <ThemedText type="footnote" themeColor="textSecondary" style={styles.semibold}>
        {label}
      </ThemedText>
      <TextInput
        value={value}
        onChangeText={(v) => {
          onChange(v);
          setStatus(null);
        }}
        onSubmitEditing={() => save()}
        placeholder={placeholder}
        placeholderTextColor={theme.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={secret ? "default" : "url"}
        secureTextEntry={secret}
        returnKeyType="done"
        accessibilityLabel={label}
        style={[styles.input, { color: theme.text, backgroundColor: theme.fill }]}
      />
    </View>
  );

  const message =
    status === "invalid"
      ? t("settings.serverInvalid")
      : status === "saved"
        ? t("settings.serverSaved")
        : t("settings.serverHint");

  return (
    <Group header={t("settings.server")}>
      <View style={styles.server}>
        {field(t("settings.address"), text, setText, "http://192.168.1.20:3000")}
        {field(t("settings.accessKey"), key, setKey, "••••••••", true)}
        <ThemedText
          type="footnote"
          accessibilityLiveRegion="polite"
          style={{ color: status === "invalid" ? theme.danger : theme.textSecondary }}
        >
          {message}
        </ThemedText>
        <PrimaryButton kind="secondary" title={t("settings.serverSave")} onPress={() => save()} />
        <PrimaryButton
          kind="tint"
          icon={found === undefined ? undefined : "wifi"}
          title={found === undefined ? t("settings.searching") : t("settings.findServer")}
          disabled={found === undefined}
          onPress={find}
        />
        {found === undefined && <ActivityIndicator color={theme.textSecondary} />}
        {found?.length === 0 && (
          <ThemedText type="footnote" themeColor="textSecondary">
            {t("settings.noServerFound")}
          </ThemedText>
        )}
        {found && found.length > 0 && (
          <ThemedText type="footnote" themeColor="textSecondary">
            {t("settings.serversFound")}
          </ThemedText>
        )}
      </View>
      {found?.map((url) => (
        <Row key={url} title={url} chevron onPress={() => save(url)} />
      ))}
    </Group>
  );
}

/** Settings, from the profile: Pro, Home layout, language, display (pinyin), TPASS pass, server, about. */
export default function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const settings = useSettings();

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("settings.title")} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <Group>
          <Row
            first
            icon="sparkle"
            iconBg={theme.brandTint}
            iconColor={theme.brandOnTint}
            title={t("pro.title")}
            subtitle={settings.pro.notified ? t("pro.settingsRowDone") : t("pro.settingsRow")}
            chevron
            onPress={() => router.push({ pathname: "/pro", params: { from: "settings" } })}
          />
        </Group>

        <HomeSettings />

        <Group header={t("settings.language")}>
          {LANGUAGES.map((l, i) => (
            <Row
              key={l.label}
              first={i === 0}
              title={
                <ThemedText type={settings.locale === l.value ? "smallBold" : "default"} plain={l.value === "ja"}>
                  {l.label}
                </ThemedText>
              }
              checked={settings.locale === l.value}
              onPress={() => settings.setLocale(l.value)}
            />
          ))}
        </Group>

        <DisplaySettings />

        <FeedbackSettings />

        <LiftSettings />

        <Group header={t("settings.tpassPass")}>
          <Row
            first
            title={t("tpass.none")}
            checked={settings.tpassId === null}
            onPress={() => settings.setTpassId(null)}
          />
          {TPASS_PASSES.map((p) => {
            const checked = settings.tpassId === p.id;
            return (
              <Row
                key={p.id}
                title={
                  <ThemedText type={checked ? "smallBold" : "default"} lang="zh">
                    {p.name.zh}
                  </ThemedText>
                }
                subtitle={locale === "zh-TW" ? p.name.en : p.name[locale]}
                trailing={
                  <ThemedText type="small" themeColor={checked ? "text" : "onFill"} style={styles.price}>
                    {`NT$${p.priceTwd}${p.residentPriceTwd ? ` / ${p.residentPriceTwd}` : ""}`}
                  </ThemedText>
                }
                checked={checked}
                onPress={() => settings.setTpassId(p.id)}
              />
            );
          })}
        </Group>

        <ServerSettings />

        <Group header={t("settings.about")}>
          <View style={styles.about}>
            <ThemedText type="small">{t("settings.dataSource")}</ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              {`TWCommute ${Constants.expoConfig?.version ?? ""}`}
            </ThemedText>
          </View>
        </Group>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  semibold: { fontWeight: 600 },
  content: { padding: 16, paddingTop: 8, gap: 24 },
  preview: { gap: 6, paddingTop: 12, paddingBottom: 16, borderTopWidth: StyleSheet.hairlineWidth },
  previewBox: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: Radii.input },
  previewName: { fontSize: 18, lineHeight: 23 },
  server: { gap: 12, paddingVertical: 14 },
  field: { gap: 6 },
  input: { height: 48, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, paddingVertical: 0 },
  price: { fontWeight: 600, fontVariant: ["tabular-nums"] },
  about: { gap: 8, paddingVertical: 14 },
});
