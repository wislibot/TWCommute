import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet } from "react-native";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { Notice } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";

/**
 * Says why trips have no YouBike when the stations around are closed or suspended: one short line
 * that opens to the full explanation. `floating` is the pill anchored to the map on the home screen.
 */
export function BikeOutageNotice({ floating }: { floating?: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const text = open ? t("bike.outage") : t("bike.outageShort");
  if (!floating) {
    return (
      <Notice
        tone="caution"
        text={text}
        action={open ? undefined : t("common.details")}
        onPress={() => setOpen((o) => !o)}
        expanded={open}
      />
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((o) => !o)}
      style={[
        styles.pill,
        open && styles.open,
        { backgroundColor: theme.cautionBg, borderColor: theme.cardEdge, shadowColor: theme.shadow },
      ]}
    >
      <Icon name="warning" size={18} color={theme.notice} />
      <ThemedText type="small" style={[styles.text, { color: theme.cautionText }]}>
        {text}
      </ThemedText>
      {!open && <Icon name="chevron" size={14} color={theme.cautionText} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    minHeight: 46,
    borderRadius: 23,
    paddingLeft: 10,
    paddingRight: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  open: { borderRadius: 18, alignSelf: "stretch" },
  text: { flexShrink: 1, fontWeight: 600 },
});
