import { useTranslation } from "react-i18next";
import { type StyleProp, StyleSheet, type TextStyle } from "react-native";
import { ThemedText } from "@/components/themed-text";

/**
 * Source credit required by the TDX data license (資料授權利用條款 §5-2): wherever TDX data is
 * shown, name 「交通部運輸資料流通服務平臺」. Without it the data counts as unlicensed. City open data
 * (政府資料開放授權條款) needs its agencies named too: in full in `settings.dataSource`.
 */
export function DataCredit({ style }: { style?: StyleProp<TextStyle> }) {
  const { t } = useTranslation();
  return (
    <ThemedText type="small" themeColor="textSecondary" style={[styles.credit, style]} plain>
      {t("common.dataCredit")}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  credit: { fontSize: 11, lineHeight: 16, textAlign: "center", paddingVertical: 12 },
});
