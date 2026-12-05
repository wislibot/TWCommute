import { type ReactNode, useState } from "react";
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { Icon, type IconName } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

/**
 * The design system's building blocks: list cards, rows, the search field, segmented controls,
 * buttons, chips, tags and notices. Screens compose these instead of styling rows one by one.
 */

/** Every tappable card and button shrinks a little while pressed (motion.press). */
export const pressed = { transform: [{ scale: 0.97 }] } as const;

/**
 * A section: optional label above, a rounded card, optional footer below. `plain` drops the card for
 * lists drawn straight on the sheet.
 */
export function Group({
  header,
  footer,
  children,
  style,
  plain,
}: {
  header?: ReactNode;
  footer?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  plain?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.section, style]}>
      {typeof header === "string" ? <GroupHeader title={header} /> : header}
      <View style={plain ? undefined : [styles.group, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
        {children}
      </View>
      {footer && (
        <ThemedText type="footnote" themeColor="textSecondary">
          {footer}
        </ThemedText>
      )}
    </View>
  );
}

/** A section label: quiet, sentence case, with an optional element on the right. */
export function GroupHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return (
    <View style={styles.groupHeader}>
      <ThemedText type="label" themeColor="textTertiary" style={styles.flexShrink}>
        {title}
      </ThemedText>
      {trailing}
    </View>
  );
}

/** A rounded square holding an icon: 36 pt in lists, mode-coloured or neutral. */
export function IconTile({ name, bg, fg, size = 36 }: { name: IconName; bg?: string; fg?: string; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.tile,
        { width: size, height: size, borderRadius: Math.round(size * 0.3), backgroundColor: bg ?? theme.fill },
      ]}
    >
      <Icon name={name} size={Math.round(size * 0.5)} color={fg ?? theme.onFill} />
    </View>
  );
}

/**
 * A list row: leading tile or element, title and subtitle, trailing value or element, a check when
 * chosen and a chevron when it navigates. Rows after the first draw a hairline above.
 */
export function Row({
  title,
  subtitle,
  icon,
  iconColor,
  iconBg,
  leading,
  trailing,
  chevron,
  checked,
  first,
  onPress,
  titleColor,
  accessibilityLabel,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: IconName;
  iconColor?: string;
  iconBg?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  checked?: boolean;
  first?: boolean;
  onPress?: () => void;
  titleColor?: string;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const body = (
    <View style={[styles.row, !first && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
      {icon && <IconTile name={icon} bg={iconBg} fg={iconColor} />}
      {leading}
      <View style={styles.rowText}>
        {typeof title === "string" ? (
          <ThemedText
            type={checked ? "smallBold" : "default"}
            numberOfLines={2}
            style={titleColor ? { color: titleColor } : undefined}
          >
            {title}
          </ThemedText>
        ) : (
          title
        )}
        {typeof subtitle === "string" ? (
          <ThemedText type="caption" themeColor="textSecondary" numberOfLines={2}>
            {subtitle}
          </ThemedText>
        ) : (
          subtitle
        )}
      </View>
      {typeof trailing === "string" ? (
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {trailing}
        </ThemedText>
      ) : (
        trailing
      )}
      {checked && <Icon name="check" size={18} color={theme.tint} />}
      {chevron && <Icon name="chevron" size={16} color={theme.icon} />}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={checked === undefined ? "button" : "radio"}
      accessibilityState={checked === undefined ? undefined : { checked }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed: down }) => down && { opacity: 0.6 }}
    >
      {body}
    </Pressable>
  );
}

/** The grey search field; a button that opens the search screen, so its prompt can carry pinyin. */
export function SearchField({ placeholder, onPress }: { placeholder: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="search"
      accessibilityLabel={placeholder}
      style={({ pressed: down }) => [styles.search, { backgroundColor: theme.fill }, down && pressed]}
    >
      <Icon name="search" size={20} color={theme.textTertiary} />
      <ThemedText themeColor="textTertiary" numberOfLines={1} style={[styles.flex, styles.searchText]}>
        {placeholder}
      </ThemedText>
    </Pressable>
  );
}

/** Segmented control: a grey track and a raised thumb that slides to the chosen option. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  tall,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  /** 48 pt, for forms (Plan, Settings); 44 pt otherwise. */
  tall?: boolean;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const segment = options.length ? (width - 6) / options.length : 0;
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const thumb = useAnimatedStyle(() => ({
    width: segment,
    transform: [{ translateX: withTiming(index * segment, { duration: 160 }) }],
  }));
  return (
    <View
      style={[styles.segmented, { height: tall ? 48 : 44, backgroundColor: theme.fill }]}
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {width > 0 && (
        <Animated.View
          style={[styles.thumb, { backgroundColor: theme.backgroundSelected, shadowColor: theme.shadow }, thumb]}
        />
      )}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={styles.segment}
          >
            <ThemedText
              type="small"
              themeColor={selected ? "text" : "textSecondary"}
              style={selected && styles.bold}
              numberOfLines={1}
              // Four tabs share one row: past 135% their words would be cut.
              maxFontSizeMultiplier={1.35}
            >
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A square icon button: 44 pt in forms, 52 pt beside the search field. `on` shows it switched on. */
export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 44,
  on,
  children,
}: {
  icon?: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  size?: 44 | 48 | 52;
  on?: boolean;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={on === undefined ? "button" : "switch"}
      accessibilityState={on === undefined ? undefined : { checked: on }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed: down }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size === 52 ? Radii.button : Radii.input,
          backgroundColor: on ? theme.brandTint : theme.fill,
        },
        down && pressed,
      ]}
    >
      {icon ? (
        <Icon name={icon} size={size === 52 ? 22 : 20} color={on ? theme.brandOnTint : theme.onFill} />
      ) : (
        children
      )}
    </Pressable>
  );
}

/** A round floating control over the map (locate, back). */
export function MapButton({
  icon,
  onPress,
  accessibilityLabel,
  on,
}: {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  /** Filled: what the button turns on is on now. */
  on?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed: down }) => [
        styles.mapButton,
        { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge },
        on && { backgroundColor: theme.tint, borderColor: theme.tint },
        down && pressed,
      ]}
    >
      <Icon
        name={icon}
        size={20}
        color={on ? "#FFFFFF" : icon === "locate" || icon === "navigate" ? theme.tint : theme.text}
      />
    </Pressable>
  );
}

/** A pill filter or shortcut, 44 pt tall. `tint` for the brand action; `on` for a toggle that is on. */
export function Chip({
  icon,
  label,
  onPress,
  tint,
  on,
  accessibilityLabel,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  tint?: boolean;
  on?: boolean;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const brand = tint || on;
  const fg = brand ? theme.brandOnTint : theme.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={on === undefined ? "button" : "switch"}
      accessibilityState={on === undefined ? undefined : { checked: on }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed: down }) => [
        styles.chip,
        { backgroundColor: brand ? theme.brandTint : theme.fill },
        down && pressed,
      ]}
    >
      {icon && <Icon name={icon} size={16} color={fg} />}
      <ThemedText type="small" style={[styles.bold, { color: fg }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** A Live Line filter pill, 40 pt: ink when chosen, outlined otherwise. */
export function FilterChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      style={({ pressed: down }) => [
        styles.filter,
        on
          ? { backgroundColor: theme.tint, borderColor: theme.tint }
          : { backgroundColor: theme.surface, borderColor: theme.lineAhead },
        down && pressed,
      ]}
    >
      <ThemedText type="small" style={[styles.bold, { color: on ? "#FFFFFF" : theme.text }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** A small neutral fact (stop code, distance, "Direct · walk 320 m"): 30 pt, never a status. */
export function Tag({ icon, label }: { icon?: IconName; label: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: theme.fill }, icon && styles.tagIcon]}>
      {icon && <Icon name={icon} size={13} color={theme.onFill} />}
      <ThemedText type="caption" style={[styles.semibold, { color: theme.onFill }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

/**
 * A notice above a list. Caution (may not run, dock risk, typhoon) is amber; stopped (the operator
 * says it does not run) is red; info is neutral. An action on the right opens the details.
 */
export function Notice({
  tone,
  text,
  action,
  onPress,
  expanded,
}: {
  tone: "caution" | "stopped" | "info";
  text: string;
  action?: string;
  onPress?: () => void;
  expanded?: boolean;
}) {
  const theme = useTheme();
  const colors = {
    caution: { bg: theme.cautionBg, fg: theme.cautionText, icon: theme.notice },
    stopped: { bg: theme.dangerBg, fg: theme.danger, icon: theme.danger },
    info: { bg: theme.fill, fg: theme.onFill, icon: theme.onFill },
  }[tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : "alert"}
      accessibilityState={onPress && expanded !== undefined ? { expanded } : undefined}
      style={[styles.notice, { backgroundColor: colors.bg }]}
    >
      <Icon name="warning" size={18} color={colors.icon} />
      <ThemedText type="small" style={[styles.flex, { color: colors.fg }]}>
        {text}
      </ThemedText>
      {action && (
        <ThemedText type="small" style={[styles.bold, { color: colors.fg }]}>
          {action}
        </ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  semibold: { fontWeight: 600 },
  section: { gap: 8 },
  group: { borderRadius: Radii.card, paddingHorizontal: 16, borderWidth: StyleSheet.hairlineWidth },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 18,
  },
  tile: { alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8 },
  rowText: { flex: 1, gap: 1 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: Radii.button,
    paddingHorizontal: 14,
    height: 52,
  },
  searchText: { fontSize: 17 },
  segmented: { flexDirection: "row", borderRadius: 13, padding: 3 },
  thumb: {
    position: "absolute",
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: 10,
    shadowOpacity: 0.14,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  // The control's whole height takes the tap (48 pt when tall), not only the thumb's 42.
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    paddingHorizontal: 4,
    marginVertical: -3,
  },
  iconButton: { alignItems: "center", justifyContent: "center" },
  mapButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 22,
    // An icon's box is empty for about 2 dp at its left: 13 + that = the 14 on the right, by eye.
    paddingLeft: 13,
    paddingRight: 14,
    paddingVertical: 4,
  },
  filter: {
    minHeight: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 30,
    borderRadius: Radii.badge,
    paddingHorizontal: 9,
    alignSelf: "flex-start",
  },
  // A 13 px icon's box is empty for 3 dp at its left: 6 + that = the 9 on the right, by eye.
  tagIcon: { paddingLeft: 6 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: Radii.input,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
  },
});
