import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { goBack } from '@/lib/navigation';
import { colors, font, radius, shadow, space } from '@/theme';
import { initials, money } from '@/lib/format';

export type IconName = keyof typeof Ionicons.glyphMap;

export function useResponsive() {
  const { width } = useWindowDimensions();
  return { width, isWide: width >= 900, isTablet: width >= 640 };
}

/* ---------- Typography ---------- */

type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyStrong' | 'caption' | 'label' | 'overline';
const variants: Record<Variant, TextStyle> = {
  display: { fontSize: 34, fontWeight: font.heavy, letterSpacing: -0.8 },
  h1: { fontSize: 26, fontWeight: font.bold, letterSpacing: -0.5 },
  h2: { fontSize: 20, fontWeight: font.bold, letterSpacing: -0.3 },
  h3: { fontSize: 16, fontWeight: font.semibold },
  body: { fontSize: 15 },
  bodyStrong: { fontSize: 15, fontWeight: font.semibold },
  caption: { fontSize: 13, color: colors.textMuted },
  label: { fontSize: 13, fontWeight: font.semibold, color: colors.textMuted },
  overline: { fontSize: 11, fontWeight: font.bold, letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle },
};

export function T({
  variant = 'body',
  color,
  style,
  children,
  numberOfLines,
  center,
}: {
  variant?: Variant;
  color?: string;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
  center?: boolean;
}) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ color: colors.text }, variants[variant], color ? { color } : null, center ? { textAlign: 'center' } : null, style]}
    >
      {children}
    </Text>
  );
}

export function Money({
  cents,
  variant = 'bodyStrong',
  sign,
  colored,
  color,
  style,
  whole,
}: {
  cents: number;
  variant?: Variant;
  sign?: boolean;
  colored?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  whole?: boolean;
}) {
  const c = color ?? (colored ? (cents > 0 ? colors.success : cents < 0 ? colors.text : colors.textMuted) : undefined);
  return (
    <T variant={variant} color={c} style={[font.numeric, style]}>
      {money(cents, { sign, whole })}
    </T>
  );
}

/* ---------- Layout ---------- */

export function Screen({
  children,
  title,
  subtitle,
  back,
  actions,
  scroll = true,
  onRefresh,
  refreshing = false,
  maxWidth = 1120,
}: {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  back?: boolean;
  actions?: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  maxWidth?: number;
}) {
  const { isWide } = useResponsive();
  const pad = isWide ? space.xxl : space.lg;

  // Android's back button/gesture should behave like the on-screen back arrow.
  useFocusEffect(
    useCallback(() => {
      if (!back || Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        goBack();
        return true;
      });
      return () => sub.remove();
    }, [back]),
  );
  const header = title ? (
    <View style={[styles.header, { marginBottom: isWide ? space.xl : space.lg }]}>
      {back && (
        <IconButton
          icon="chevron-back"
          onPress={goBack}
          label="Back"
          style={{ marginRight: space.sm, marginLeft: -6 }}
        />
      )}
      <View style={{ flex: 1 }}>
        <T variant={isWide ? 'h1' : 'h1'} numberOfLines={1}>
          {title}
        </T>
        {subtitle ? <T variant="caption" style={{ marginTop: 2 }}>{subtitle}</T> : null}
      </View>
      {actions ? <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>{actions}</View> : null}
    </View>
  ) : null;

  const inner = (
    <View style={{ width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: pad, paddingTop: isWide ? space.xxl : space.md, paddingBottom: space.xxl * 2 }}>
      {header}
      {children}
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
        >
          {inner}
        </ScrollView>
      ) : (
        inner
      )}
    </SafeAreaView>
  );
}

export function Card({
  children,
  style,
  onPress,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
}) {
  const content = [styles.card, padded && { padding: space.lg }, style];
  if (!onPress) return <View style={content}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed, hovered }: any) => [content, hovered && styles.cardHover, pressed && { opacity: 0.85, transform: [{ scale: 0.995 }] }]}>
      {children}
    </Pressable>
  );
}

export function SectionTitle({ title, action, style }: { title: string; action?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md, marginTop: space.xl }, style]}>
      <T variant="h3">{title}</T>
      {action}
    </View>
  );
}

export function Grid({ children, min = 300, gap = space.lg }: { children: ReactNode; min?: number; gap?: number }) {
  const { width } = useResponsive();
  const sidebar = width >= 900 ? 240 : 0;
  const usable = Math.min(width - sidebar, 1120) - (width >= 900 ? space.xxl * 2 : space.lg * 2);
  const cols = Math.max(1, Math.floor((usable + gap) / (min + gap)));
  const items = Array.isArray(children) ? children.flat().filter(Boolean) : [children];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -gap / 2 }}>
      {items.map((child, i) => (
        <View key={i} style={{ width: `${100 / cols}%`, paddingHorizontal: gap / 2, marginBottom: gap }}>
          {child}
        </View>
      ))}
    </View>
  );
}

export const Divider = ({ style }: { style?: StyleProp<ViewStyle> }) => <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }, style]} />;

/* ---------- Controls ---------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light';

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  size = 'md',
  style,
  full,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  full?: boolean;
}) {
  const palette: Record<ButtonVariant, { bg: string; fg: string; border?: string }> = {
    primary: { bg: colors.primary, fg: '#fff' },
    secondary: { bg: colors.surface, fg: colors.text, border: colors.border },
    ghost: { bg: 'transparent', fg: colors.primary },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    light: { bg: 'rgba(255,255,255,0.18)', fg: '#fff' },
  };
  const p = palette[variant];
  const h = size === 'sm' ? 34 : size === 'lg' ? 52 : 44;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={({ pressed, hovered }: any) => [
        {
          height: h,
          paddingHorizontal: size === 'sm' ? space.md : space.lg,
          borderRadius: radius.md,
          backgroundColor: p.bg,
          borderWidth: p.border ? 1 : 0,
          borderColor: p.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.sm,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
          alignSelf: full ? 'stretch' : 'auto',
        },
        hovered && !disabled && variant === 'primary' && { backgroundColor: colors.primaryDark },
        hovered && !disabled && (variant === 'secondary' || variant === 'ghost') && { backgroundColor: colors.surfaceAlt },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.fg} size="small" />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={p.fg} />}
          <Text style={{ color: p.fg, fontWeight: font.semibold, fontSize: size === 'sm' ? 13 : 15 }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  color = colors.text,
  bg,
  size = 22,
  style,
  label,
}: {
  icon: IconName;
  onPress?: () => void;
  color?: string;
  bg?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed, hovered }: any) => [
        { width: 38, height: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: bg },
        hovered && !bg && { backgroundColor: 'rgba(15,23,42,0.05)' },
        pressed && { opacity: 0.6 },
        style,
      ]}
    >
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  );
}

export function Input({
  label,
  error,
  prefix,
  hint,
  style,
  ...props
}: TextInputProps & { label?: string; error?: string | null; prefix?: string; hint?: string }) {
  return (
    <View style={[{ marginBottom: space.lg }, style as any]}>
      {label ? <T variant="label" style={{ marginBottom: 6 }}>{label}</T> : null}
      <View style={[styles.input, error ? { borderColor: colors.danger } : null]}>
        {prefix ? <T variant="body" color={colors.textMuted} style={{ marginRight: 4 }}>{prefix}</T> : null}
        <TextInput
          placeholderTextColor={colors.textSubtle}
          style={[{ flex: 1, minWidth: 0, width: '100%', fontSize: 16, color: colors.text, paddingVertical: 0, height: '100%' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null]}
          {...props}
        />
      </View>
      {error ? <T variant="caption" color={colors.danger} style={{ marginTop: 6 }}>{error}</T> : hint ? <T variant="caption" style={{ marginTop: 6 }}>{hint}</T> : null}
    </View>
  );
}

export function MoneyInput(props: Omit<TextInputProps, 'keyboardType'> & { label?: string; error?: string | null; hint?: string }) {
  return <Input prefix="$" keyboardType="decimal-pad" placeholder="0.00" inputMode="decimal" {...props} />;
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  color = colors.primary,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName | string;
  color?: string;
}) {
  const isEmoji = icon && !(icon in Ionicons.glyphMap);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 12,
          height: 34,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: selected ? color : colors.border,
          backgroundColor: selected ? `${color}14` : colors.surface,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon ? isEmoji ? <Text style={{ fontSize: 14 }}>{icon}</Text> : <Ionicons name={icon as IconName} size={15} color={selected ? color : colors.textMuted} /> : null}
      <Text style={{ fontSize: 13, fontWeight: font.semibold, color: selected ? color : colors.textMuted }}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: '#EEF0F5', borderRadius: radius.md, padding: 3 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[{ flex: 1, height: 34, borderRadius: radius.sm + 1, alignItems: 'center', justifyContent: 'center' }, active && { backgroundColor: colors.surface, ...(shadow as object) }]}
          >
            <Text style={{ fontSize: 13, fontWeight: font.semibold, color: active ? colors.text : colors.textMuted }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Display ---------- */

export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'success' | 'danger' | 'warning' | 'primary'; icon?: IconName }) {
  const map = {
    neutral: [colors.surfaceAlt, colors.textMuted],
    success: [colors.successSoft, colors.success],
    danger: [colors.dangerSoft, colors.danger],
    warning: [colors.warningSoft, colors.warning],
    primary: [colors.primarySoft, colors.primary],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>
      {icon && <Ionicons name={icon} size={12} color={fg} />}
      <Text style={{ fontSize: 11, fontWeight: font.bold, color: fg }}>{label}</Text>
    </View>
  );
}

export function ProgressBar({ value, color = colors.primary, height = 8, track = '#EEF0F5' }: { value: number; color?: string; height?: number; track?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden' }}>
      <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: color, borderRadius: height }} />
    </View>
  );
}

/** Horizontal bar split into colored segments, e.g. how an account's money is divided. */
export function StackedBar({ segments, height = 10, track = '#EEF0F5' }: { segments: { value: number; color: string }[]; height?: number; track?: string }) {
  const total = segments.reduce((s, x) => s + Math.max(x.value, 0), 0);
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden', flexDirection: 'row', gap: total ? 2 : 0 }}>
      {total > 0 && segments.filter((s) => s.value > 0).map((s, i) => <View key={i} style={{ flex: s.value / total, backgroundColor: s.color }} />)}
    </View>
  );
}

export function IconBubble({ icon, color = colors.primary, size = 40, emoji }: { icon?: IconName; color?: string; size?: number; emoji?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: `${color}1A`, alignItems: 'center', justifyContent: 'center' }}>
      {emoji ? <Text style={{ fontSize: size * 0.5 }}>{emoji}</Text> : icon ? <Ionicons name={icon} size={size * 0.5} color={color} /> : null}
    </View>
  );
}

export function Avatar({ name, size = 36, color = colors.primary }: { name: string; size?: number; color?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surface }}>
      <Text style={{ color: '#fff', fontWeight: font.bold, fontSize: size * 0.38 }}>{initials(name)}</Text>
    </View>
  );
}

export function ListItem({
  icon,
  iconColor,
  emoji,
  title,
  subtitle,
  right,
  onPress,
  style,
}: {
  icon?: IconName;
  iconColor?: string;
  emoji?: string;
  title: string;
  subtitle?: string | null;
  right?: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const body = (
    <>
      {(icon || emoji) && <IconBubble icon={icon} emoji={emoji} color={iconColor} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>{title}</T>
        {subtitle ? <T variant="caption" numberOfLines={1} style={{ marginTop: 2 }}>{subtitle}</T> : null}
      </View>
      {right}
    </>
  );
  const base = [{ flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, paddingVertical: space.md }, style];
  if (!onPress) return <View style={base}>{body}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed, hovered }: any) => [base, hovered && { backgroundColor: colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
      {body}
    </Pressable>
  );
}

export function Banner({
  tone = 'warning',
  icon,
  title,
  message,
  action,
}: {
  tone?: 'warning' | 'danger' | 'primary' | 'success';
  icon?: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  const map = {
    warning: [colors.warningSoft, colors.warning, 'warning-outline'],
    danger: [colors.dangerSoft, colors.danger, 'alert-circle-outline'],
    primary: [colors.primarySoft, colors.primary, 'information-circle-outline'],
    success: [colors.successSoft, colors.success, 'checkmark-circle-outline'],
  } as const;
  const [bg, fg, defIcon] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.lg, padding: space.lg, flexDirection: 'row', gap: space.md, alignItems: 'flex-start', marginBottom: space.lg, flexWrap: 'wrap' }}>
      <Ionicons name={icon ?? (defIcon as IconName)} size={22} color={fg} />
      <View style={{ flex: 1, minWidth: 200 }}>
        <T variant="bodyStrong" color={colors.text}>{title}</T>
        {message ? <T variant="caption" style={{ marginTop: 2 }} color={colors.textMuted}>{message}</T> : null}
      </View>
      {action}
    </View>
  );
}

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.lg, gap: space.sm }}>
      <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm }}>
        <Ionicons name={icon} size={30} color={colors.primary} />
      </View>
      <T variant="h3" center>{title}</T>
      {message ? <T variant="caption" center style={{ maxWidth: 360 }}>{message}</T> : null}
      {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl, gap: space.md }}>
      <ActivityIndicator color={colors.primary} />
      {label ? <T variant="caption">{label}</T> : null}
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <EmptyState
      icon="cloud-offline-outline"
      title="Couldn't load this"
      message={error instanceof Error ? error.message : String(error)}
      action={onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} /> : undefined}
    />
  );
}

/* ---------- Sheet (modal) ---------- */

/** Bottom sheet on phones, centered dialog on tablets / desktop. */
export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 520,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const { isTablet, width: screenW } = useResponsive();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) Animated.spring(anim, { toValue: 1, useNativeDriver: Platform.OS !== 'web', damping: 22, stiffness: 220 }).start();
    else anim.setValue(0);
  }, [visible, anim]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [isTablet ? 24 : 400, 0] });
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: isTablet ? 'center' : 'flex-end', alignItems: 'center' }}>
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} onPress={onClose} />
          <Animated.View
            style={[
              styles.sheet,
              isTablet
                ? { width: Math.min(width, screenW - 32), borderRadius: radius.xl, maxHeight: '90%' }
                : { width: '100%', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '92%', paddingBottom: insets.bottom },
              { transform: [{ translateY }], opacity: anim },
            ]}
          >
            {!isTablet && <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, alignSelf: 'center', marginTop: 8 }} />}
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.md }}>
              <View style={{ flex: 1 }}>
                <T variant="h2">{title}</T>
                {subtitle ? <T variant="caption" style={{ marginTop: 4 }}>{subtitle}</T> : null}
              </View>
              <IconButton icon="close" onPress={onClose} bg={colors.surfaceAlt} size={20} label="Close" />
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.lg }} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
            {footer ? <View style={{ paddingHorizontal: space.xl, paddingVertical: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>{footer}</View> : null}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ---------- Helpers ---------- */

export function confirm(title: string, message: string, onConfirm: () => void, confirmLabel = 'Delete') {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, ...(shadow as object) },
  cardHover: Platform.select({ web: { boxShadow: '0 2px 4px rgba(15,23,42,0.06), 0 12px 28px rgba(15,23,42,0.10)', transform: [{ translateY: -1 }] } as any, default: {} }),
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
  },
  sheet: { backgroundColor: colors.surface, overflow: 'hidden', ...(shadow as object) },
});
