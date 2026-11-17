import { router } from "expo-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { errorText } from "@/lib/api";

/** A grey capsule with − and + halves, 44 pt tall. */
export function Stepper({
  minusLabel,
  plusLabel,
  onMinus,
  onPlus,
}: {
  minusLabel: string;
  plusLabel: string;
  onMinus: () => void;
  onPlus: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.stepper, { backgroundColor: theme.fill }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={minusLabel}
        onPress={onMinus}
        style={({ pressed: down }) => [styles.stepHalf, down && { opacity: 0.5 }]}
      >
        <ThemedText type="title3">−</ThemedText>
      </Pressable>
      <View style={[styles.stepDivider, { backgroundColor: theme.border }]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={plusLabel}
        onPress={onPlus}
        style={({ pressed: down }) => [styles.stepHalf, down && { opacity: 0.5 }]}
      >
        <ThemedText type="title3">+</ThemedText>
      </Pressable>
    </View>
  );
}

/**
 * Buttons. `primary` (56 pt, one per screen, pinned above the home indicator), `secondary` (grey)
 * and `tint` (soft brand) at 50 pt. Disabled is faded but still announced.
 */
export function PrimaryButton({
  title,
  detail,
  icon,
  onPress,
  disabled,
  kind = "primary",
  large = kind === "primary",
}: {
  title: string;
  /** Quieter text after the title, e.g. which bus and when. */
  detail?: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  kind?: "primary" | "secondary" | "tint";
  /** 56 pt like the primary button, for a secondary one beside it. */
  large?: boolean;
}) {
  const theme = useTheme();
  const colors = {
    primary: { bg: theme.tint, fg: "#FFFFFF" },
    secondary: { bg: theme.fill, fg: theme.text },
    tint: { bg: theme.brandTint, fg: theme.brandOnTint },
  }[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed: down }) => [
        styles.button,
        large ? styles.primary : styles.secondary,
        { backgroundColor: colors.bg, shadowColor: theme.tint, opacity: disabled ? 0.38 : 1 },
        kind === "primary" && !disabled && styles.primaryShadow,
        down && pressed,
      ]}
    >
      {icon && <Icon name={icon} size={20} color={colors.fg} />}
      <ThemedText style={[styles.buttonText, !large && styles.buttonTextSmall, { color: colors.fg }]}>
        {title}
      </ThemedText>
      {detail && (
        <ThemedText style={[styles.buttonDetail, { color: colors.fg }]} numberOfLines={1}>
          {detail}
        </ThemedText>
      )}
    </Pressable>
  );
}

/** The bar pinned to the bottom that holds a screen's primary button. */
export function Footer({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <SafeAreaView
      edges={["bottom"]}
      style={[styles.footer, { backgroundColor: theme.background, borderTopColor: theme.border }]}
    >
      {children}
    </SafeAreaView>
  );
}

/**
 * What went wrong and what to do: no connection (retry), or the server wants an access key (open
 * Settings). It never apologises and never leaves the user without a next step.
 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const key = errorText(error);
  const needsKey = key === "errors.unauthorized";
  return (
    <View
      accessibilityRole="alert"
      style={[styles.error, { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow }]}
    >
      <View style={[styles.errorTile, { backgroundColor: needsKey ? theme.brandTint : theme.fill }]}>
        <Icon name={needsKey ? "key" : "offline"} size={30} color={needsKey ? theme.tint : theme.onFill} />
      </View>
      <ThemedText type="title3" style={styles.center}>
        {needsKey ? t("errors.keyTitle") : t("errors.offlineTitle")}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
        {t(key)}
      </ThemedText>
      <View style={styles.stretch}>
        {needsKey ? (
          <PrimaryButton title={t("settings.open")} onPress={() => router.push("/settings")} />
        ) : (
          <PrimaryButton title={t("common.retry")} icon="refresh" onPress={onRetry} />
        )}
      </View>
    </View>
  );
}

/** A round back button: on a page it sits on a card, over a map it floats. */
/** Back, or home when the screen was opened straight from a link and has nothing to go back to. */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

export function BackButton() {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Pressable
      onPress={goBack}
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      hitSlop={4}
      style={({ pressed: down }) => [
        styles.back,
        { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
        down && pressed,
      ]}
    >
      <Icon name="back" size={20} color={theme.text} />
    </Pressable>
  );
}

/** A full-page screen's header: the back button and a large title, or custom content beside it. */
export function ScreenHeader({ title, children }: { title?: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <BackButton />
      {title !== undefined && (
        <ThemedText type="title" accessibilityRole="header" style={styles.flex} numberOfLines={2}>
          {title}
        </ThemedText>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stepper: { flexDirection: "row", alignItems: "center", borderRadius: Radii.input, height: 44, overflow: "hidden" },
  stepHalf: { width: 48, height: 44, alignItems: "center", justifyContent: "center" },
  stepDivider: { width: StyleSheet.hairlineWidth, height: 24 },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 16 },
  primary: { minHeight: 56, borderRadius: Radii.card },
  secondary: { minHeight: 50, borderRadius: Radii.button },
  primaryShadow: { shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  buttonText: { fontSize: 17, lineHeight: 22, fontWeight: 700 },
  buttonTextSmall: { fontSize: 15 },
  buttonDetail: { fontSize: 15, lineHeight: 20, fontWeight: 500, opacity: 0.92, flexShrink: 1 },
  footer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  center: { textAlign: "center" },
  stretch: { alignSelf: "stretch", marginTop: 6 },
  error: {
    alignItems: "center",
    gap: 12,
    padding: 20,
    paddingTop: 28,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  errorTile: { width: 68, height: 68, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
