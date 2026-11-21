import type { SupabaseClient } from "@supabase/supabase-js";
import * as AppleAuthentication from "expo-apple-authentication";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton, ScreenHeader } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, Row } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { deleteAccount, signOut, sync, useAccount } from "@/lib/account";
import { formatTime } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";

/** Where the sign-in email's link opens the app (app/auth.tsx); allowed in Supabase's redirect URLs. */
const AUTH_LINK = "twcommute://auth";

/**
 * The optional account (docs/PRODUCT.md, "Accounts"): sign in with Apple or a code sent by email to
 * keep saved places and a few settings on every phone. Everything in the app works without it.
 */
export default function AccountScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const email = useAccount((s) => s.email);
  const userId = useAccount((s) => s.userId);

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("account.title")} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
      >
        {!supabase ? (
          <ThemedText themeColor="textSecondary">{t("account.unavailable")}</ThemedText>
        ) : userId ? (
          <SignedIn email={email} />
        ) : (
          <SignIn client={supabase} />
        )}
      </ScrollView>
    </ThemedView>
  );
}

/** A Supabase auth error in the rider's words. */
function useErrorText() {
  const { t } = useTranslation();
  return (e: unknown) => {
    const err = e as { status?: number; code?: string } | null;
    if (err?.status === 429 || err?.code === "over_email_send_rate_limit") return t("account.tooMany");
    if (err?.code === "otp_expired" || err?.code === "invalid_credentials" || err?.status === 403)
      return t("account.badCode");
    return t("account.failed");
  };
}

function SignIn({ client }: { client: SupabaseClient }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const scheme = useColorScheme();
  const errorText = useErrorText();
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apple, setApple] = useState(false);
  useEffect(() => {
    if (Platform.OS === "ios") AppleAuthentication.isAvailableAsync().then(setApple, () => {});
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const send = (to: string) =>
    run(async () => {
      const { error: e } = await client.auth.signInWithOtp({
        email: to,
        // `locale` picks the email's language (supabase/templates); Supabase keeps it from sign-up.
        options: { shouldCreateUser: true, emailRedirectTo: AUTH_LINK, data: { locale } },
      });
      if (e) throw e;
      setSentTo(to);
      setCode("");
    });
  const verify = () =>
    run(async () => {
      const { error: e } = await client.auth.verifyOtp({ email: sentTo ?? "", token: code, type: "email" });
      if (e) throw e;
      router.back();
    });
  const withApple = () =>
    run(async () => {
      try {
        const credential = await AppleAuthentication.signInAsync({
          requestedScopes: [
            AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
            AppleAuthentication.AppleAuthenticationScope.EMAIL,
          ],
        });
        if (!credential.identityToken) throw new Error("no identity token");
        const { error: e } = await client.auth.signInWithIdToken({
          provider: "apple",
          token: credential.identityToken,
        });
        if (e) throw e;
        router.back();
      } catch (e) {
        // The rider closed Apple's sheet: not an error to show.
        if ((e as { code?: string }).code !== "ERR_REQUEST_CANCELED") throw e;
      }
    });

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const field = [styles.field, { color: theme.text, backgroundColor: theme.fill }];

  return (
    <View style={styles.stack}>
      <ThemedText themeColor="textSecondary">{t("account.intro")}</ThemedText>

      {apple && !sentTo && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={
            scheme === "dark"
              ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
              : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
          }
          cornerRadius={Radii.button}
          style={styles.apple}
          onPress={withApple}
        />
      )}

      {sentTo ? (
        <View style={styles.stack}>
          <ThemedText>{t("account.codeSent", { email: sentTo })}</ThemedText>
          <TextInput
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 8))}
            onSubmitEditing={() => code.length >= 6 && verify()}
            placeholder="123456"
            placeholderTextColor={theme.textTertiary}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            autoFocus
            accessibilityLabel={t("account.code")}
            style={[field, styles.code]}
          />
          <PrimaryButton title={t("account.verify")} onPress={verify} disabled={busy || code.length < 6} />
          <View style={styles.row}>
            <PrimaryButton
              title={t("account.resend")}
              kind="secondary"
              large={false}
              onPress={() => send(sentTo)}
              disabled={busy}
            />
            <PrimaryButton
              title={t("account.changeEmail")}
              kind="secondary"
              large={false}
              onPress={() => setSentTo(null)}
              disabled={busy}
            />
          </View>
        </View>
      ) : (
        <View style={styles.stack}>
          {apple && (
            <ThemedText type="footnote" themeColor="textTertiary" style={styles.center}>
              {t("account.orEmail")}
            </ThemedText>
          )}
          <TextInput
            value={email}
            onChangeText={setEmail}
            onSubmitEditing={() => validEmail && send(email.trim())}
            placeholder={t("account.email")}
            placeholderTextColor={theme.textTertiary}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t("account.email")}
            style={field}
          />
          <PrimaryButton
            title={t("account.sendCode")}
            onPress={() => send(email.trim())}
            disabled={busy || !validEmail}
          />
        </View>
      )}

      {busy && <ActivityIndicator />}
      {error && (
        <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      )}
      <ThemedText type="footnote" themeColor="textTertiary">
        {t("account.keeps")}
      </ThemedText>
    </View>
  );
}

function SignedIn({ email }: { email: string | null }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const errorText = useErrorText();
  const syncedAt = useAccount((s) => s.syncedAt);
  const dropped = useAccount((s) => s.dropped);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncNow = async () => {
    setBusy(true);
    setError(null);
    try {
      await sync();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const confirmDelete = () =>
    Alert.alert(t("account.deleteConfirm"), t("account.deleteBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("account.delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await deleteAccount();
            router.back();
          } catch (e) {
            setError(errorText(e));
          }
        },
      },
    ]);

  return (
    <View style={styles.stack}>
      <Group>
        <Row
          first
          icon="check"
          iconBg={theme.liveTint}
          iconColor={theme.liveOnTint}
          title={email ?? t("account.title")}
          subtitle={
            syncedAt
              ? t("account.synced", { time: formatTime(new Date(syncedAt).toISOString(), locale) })
              : t("account.notSynced")
          }
          trailing={busy ? <ActivityIndicator /> : undefined}
          onPress={syncNow}
          accessibilityLabel={t("account.syncNow")}
        />
      </Group>
      {dropped > 0 && (
        <ThemedText type="footnote" themeColor="textSecondary">
          {t("account.dropped", { count: dropped })}
        </ThemedText>
      )}
      <ThemedText type="footnote" themeColor="textTertiary">
        {t("account.keeps")}
      </ThemedText>
      {error && <ThemedText themeColor="danger">{error}</ThemedText>}
      <PrimaryButton
        title={t("account.signOut")}
        kind="secondary"
        onPress={() => signOut().then(() => router.back())}
      />
      <PrimaryButton title={t("account.delete")} kind="secondary" large={false} onPress={confirmDelete} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingTop: 8 },
  stack: { gap: 14 },
  row: { flexDirection: "row", gap: 10 },
  center: { textAlign: "center" },
  apple: { height: 56, width: "100%" },
  field: { height: 52, borderRadius: Radii.input, paddingHorizontal: 14, fontSize: 17 },
  code: { fontSize: 28, letterSpacing: 8, fontWeight: 700, textAlign: "center", height: 64 },
});
