import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { PrimaryButton } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { supabase } from "@/lib/supabase";

/**
 * Where the sign-in email's link lands (`twcommute://auth?code=…`). The code only works on the
 * phone that asked for it (PKCE: lib/supabase), and only once.
 */
export default function AuthScreen() {
  const { t } = useTranslation();
  // supabase-js adds `sb_flow_id` to the link to find this attempt's PKCE verifier; outside a
  // browser it can't read the URL itself, so it's passed on.
  const { code, sb_flow_id, error_description } = useLocalSearchParams<{
    code?: string;
    sb_flow_id?: string;
    error_description?: string;
  }>();
  const [failed, setFailed] = useState(!!error_description || !code);

  useEffect(() => {
    if (!supabase || !code) return;
    setFailed(false);
    supabase.auth
      .exchangeCodeForSession(code, sb_flow_id ? { flowId: sb_flow_id } : undefined)
      .then(({ error }) => {
        if (error) setFailed(true);
        else router.replace("/account");
      })
      .catch(() => setFailed(true));
  }, [code, sb_flow_id]);

  return (
    <ThemedView style={styles.center}>
      {failed ? (
        <View style={styles.stack}>
          <ThemedText type="subtitle" style={styles.text}>
            {t("account.linkFailed")}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.text}>
            {t("account.linkFailedBody")}
          </ThemedText>
          <PrimaryButton title={t("account.title")} onPress={() => router.replace("/account")} />
        </View>
      ) : (
        <View style={styles.stack}>
          <ActivityIndicator />
          <ThemedText themeColor="textSecondary" style={styles.text}>
            {t("account.signingIn")}
          </ThemedText>
        </View>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", padding: 24 },
  stack: { gap: 16 },
  text: { textAlign: "center" },
});
