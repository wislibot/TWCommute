import type { ReactNode } from "react";
import { StyleSheet, Text, type TextProps, type TextStyle, View, type ViewStyle } from "react-native";

import { Fonts, type ThemeColor } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useLocale, usePinyin } from "@/lib/hooks";
import { hasHan, rubySegments } from "@/lib/pinyin";

/**
 * The design's type scale. Names and labels use the system face (PingFang TC / Noto Sans TC for
 * Chinese); countdowns, durations and counts use Archivo Condensed (`num*`), always as digits.
 */
export type ThemedTextProps = TextProps & {
  type?:
    | "default"
    | "title"
    | "subtitle"
    | "title3"
    | "headline"
    | "small"
    | "smallBold"
    | "label"
    | "footnote"
    | "caption"
    | "numHero"
    | "numDuration"
    | "numCount";
  themeColor?: ThemeColor;
  /**
   * Chinese data, such as stop names. Pinyin goes over Chinese wherever it is on, except over the
   * Japanese interface's own kanji: in Japanese only text marked `lang="zh"` gets it.
   */
  lang?: "zh";
  /** Never pinyin: names in their own script (日本語) and the legal data credit. */
  plain?: boolean;
};

export function ThemedText({ style, type = "default", themeColor, lang, plain, children, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  const pinyin = usePinyin();
  const locale = useLocale();
  const textStyle = [{ color: theme[themeColor ?? "text"] }, styles[type], style];
  const text = plainText(children);
  if (pinyin && !plain && text && (lang === "zh" || locale !== "ja") && hasHan(text)) {
    return <Ruby text={text} style={StyleSheet.flatten(textStyle)} {...rest} />;
  }
  return (
    <Text style={textStyle} {...rest}>
      {children}
    </Text>
  );
}

function plainText(children: ReactNode): string | null {
  if (typeof children === "string") return children;
  if (Array.isArray(children) && children.every((c) => typeof c === "string" || typeof c === "number"))
    return children.join("");
  return null;
}

/** Style keys that belong on each piece of text; everything else (margins, flex) is layout. */
const TEXT_KEYS = new Set([
  "color",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "fontVariant",
  "letterSpacing",
  "lineHeight",
  "textDecorationLine",
  "textTransform",
  "includeFontPadding",
]);

/**
 * Chinese with pinyin above each character, as ruby: the reading at 78% ink and about 0.6 of the
 * character size (never under 9), other text sitting on the same baseline. Screen readers get the
 * text once, without the readings.
 */
function Ruby({
  text,
  style,
  numberOfLines,
  accessibilityLabel,
  accessibilityRole = "text",
  testID,
  onLayout,
}: TextProps & { text: string; style: TextStyle }) {
  const own: Record<string, unknown> = {};
  const layout: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style)) (TEXT_KEYS.has(k) ? own : layout)[k] = v;
  const { textAlign, ...box } = layout as TextStyle;
  const base = own as TextStyle;
  const size = base.fontSize ?? 16;
  const rtSize = size <= 14 ? 9 : size < 20 ? 10 : 11;
  const oneLine = numberOfLines === 1;
  return (
    <View
      accessible
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? text}
      testID={testID}
      onLayout={onLayout}
      style={[
        styles.ruby,
        oneLine && styles.rubyOneLine,
        textAlign === "center" && styles.center,
        textAlign === "right" && styles.end,
        box as ViewStyle,
      ]}
    >
      {rubySegments(text).map((s, i) =>
        s.reading ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments of one fixed string, never reordered.
          <View key={i} style={styles.cell}>
            <Text
              style={[styles.rt, { color: base.color, fontSize: rtSize, lineHeight: Math.round(rtSize * 1.25) }]}
              numberOfLines={1}
            >
              {s.reading}
            </Text>
            <Text style={base}>{s.text}</Text>
          </View>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above.
          <Text key={i} style={base} numberOfLines={oneLine ? 1 : undefined}>
            {s.text}
          </Text>
        ),
      )}
    </View>
  );
}

const number: TextStyle = { fontFamily: Fonts.numbers, fontVariant: ["tabular-nums"] };

const styles = StyleSheet.create({
  default: { fontSize: 16, lineHeight: 22, fontWeight: 500 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: 700 },
  subtitle: { fontSize: 22, lineHeight: 28, fontWeight: 700 },
  title3: { fontSize: 20, lineHeight: 26, fontWeight: 700 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: 700 },
  small: { fontSize: 14, lineHeight: 20, fontWeight: 500 },
  smallBold: { fontSize: 15, lineHeight: 20, fontWeight: 600 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: 600 },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: 500 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: 500 },
  numHero: { ...number, fontSize: 66, lineHeight: 66, fontWeight: 800 },
  numDuration: { ...number, fontSize: 34, lineHeight: 36, fontWeight: 800 },
  numCount: { ...number, fontSize: 30, lineHeight: 32, fontWeight: 800 },
  ruby: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" },
  rubyOneLine: { flexWrap: "nowrap", overflow: "hidden" },
  center: { justifyContent: "center" },
  end: { justifyContent: "flex-end" },
  cell: { alignItems: "center", paddingHorizontal: 1.5 },
  rt: { fontWeight: 500, opacity: 0.78 },
});
