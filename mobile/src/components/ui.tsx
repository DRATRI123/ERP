/**
 * The app's small design system: screens, cards, buttons, fields, list rows, badges, stats,
 * segmented controls and empty/error states. Built on React Native primitives only.
 */
import { memo, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font, radius, space, touch, useTheme } from '../theme';

export function Screen({ children, scroll = true, padded = true, footer }: { children: ReactNode; scroll?: boolean; padded?: boolean; footer?: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[padded && { padding: space.lg }, { paddingBottom: space.xxl * 3 }]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padded && { padding: space.lg }]}>{children}</View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {body}
      {footer ? (
        <View style={{ padding: space.lg, paddingBottom: space.lg + insets.bottom, backgroundColor: c.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { c } = useTheme();
  const base = [{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [...base, pressed && { opacity: 0.85 }]}>
      {children}
    </Pressable>
  );
}

type TextTone = 'default' | 'muted' | 'primary' | 'success' | 'danger' | 'warning' | 'inverse';

export function T({ children, size = 'body', tone = 'default', weight, style, numberOfLines, align }: {
  children: ReactNode;
  size?: keyof typeof font;
  tone?: TextTone;
  weight?: '400' | '500' | '600' | '700';
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  align?: 'left' | 'center' | 'right';
}) {
  const { c } = useTheme();
  const color = {
    default: c.text,
    muted: c.textMuted,
    primary: c.primary,
    success: c.success,
    danger: c.danger,
    warning: c.warning,
    inverse: c.textInverse,
  }[tone];
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ color, fontSize: font[size], fontWeight: weight ?? (size === 'heading' || size === 'display' || size === 'title' ? '700' : '400'), textAlign: align }, style]}
    >
      {children}
    </Text>
  );
}

export function Button({ title, onPress, variant = 'primary', disabled, loading, icon, style, accessibilityHint }: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const { c } = useTheme();
  const bg = { primary: c.primary, secondary: c.primarySoft, danger: c.danger, ghost: 'transparent' }[variant];
  const fg = { primary: '#FFFFFF', secondary: c.primary, danger: '#FFFFFF', ghost: c.primary }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading }}
      accessibilityHint={accessibilityHint}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        { minHeight: touch, borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', paddingHorizontal: space.lg, gap: space.sm },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon}
      <Text style={{ color: fg, fontSize: font.bodyLarge, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

export const Field = memo(function Field({ label, error, hint, right, ...props }: TextInputProps & { label: string; error?: string | null; hint?: string; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={{ color: c.textMuted, fontSize: font.small, marginBottom: space.xs, fontWeight: '500' }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: error ? c.danger : c.border, borderRadius: radius.md, backgroundColor: c.surface, minHeight: touch }}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={c.textMuted}
          {...props}
          style={[{ flex: 1, color: c.text, fontSize: font.bodyLarge, paddingHorizontal: space.md, paddingVertical: space.sm }, props.multiline && { minHeight: 80, textAlignVertical: 'top' }]}
        />
        {right}
      </View>
      {error ? <Text style={{ color: c.danger, fontSize: font.small, marginTop: space.xs }}>{error}</Text> : hint ? <Text style={{ color: c.textMuted, fontSize: font.caption, marginTop: space.xs }}>{hint}</Text> : null}
    </View>
  );
});

export function Row({ children, style, gap = space.md }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function ListItem({ title, subtitle, right, rightSub, onPress, tone, accessibilityLabel }: {
  title: string;
  subtitle?: string | null;
  right?: string;
  rightSub?: string | null;
  onPress?: () => void;
  tone?: TextTone;
  accessibilityLabel?: string;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [{ minHeight: 64, paddingVertical: space.md, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', backgroundColor: pressed ? c.surfaceAlt : c.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }]}
    >
      <View style={{ flex: 1, paddingRight: space.md }}>
        <T weight="600" numberOfLines={1}>{title}</T>
        {subtitle ? <T size="small" tone="muted" numberOfLines={1}>{subtitle}</T> : null}
      </View>
      {right !== undefined ? (
        <View style={{ alignItems: 'flex-end' }}>
          <T weight="600" tone={tone}>{right}</T>
          {rightSub ? <T size="caption" tone="muted">{rightSub}</T> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

export function Badge({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'success' | 'danger' | 'warning' | 'primary' }) {
  const { c } = useTheme();
  const map = {
    muted: [c.surfaceAlt, c.textMuted],
    success: [c.successSoft, c.success],
    danger: [c.dangerSoft, c.danger],
    warning: [c.warningSoft, c.warning],
    primary: [c.primarySoft, c.primary],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: font.caption, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function Stat({ label, value, tone, hint, onPress }: { label: string; value: string; tone?: TextTone; hint?: string; onPress?: () => void }) {
  return (
    <Card style={{ flex: 1, minWidth: 150 }} onPress={onPress}>
      <T size="small" tone="muted">{label}</T>
      <T size="title" tone={tone} style={{ marginTop: space.xs }} numberOfLines={1}>{value}</T>
      {hint ? <T size="caption" tone="muted" style={{ marginTop: 2 }}>{hint}</T> : null}
    </Card>
  );
}

export function Segmented<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: on ? c.primary : c.surface, borderWidth: 1, borderColor: on ? c.primary : c.border }}
          >
            <Text style={{ color: on ? '#FFFFFF' : c.text, fontWeight: '600', fontSize: font.small }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function SectionTitle({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginTop: space.xl, marginBottom: space.sm }}>
      <T size="bodyLarge" weight="700">{children}</T>
      {action ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={12}>
          <T tone="primary" weight="600">{action}</T>
        </Pressable>
      ) : null}
    </Row>
  );
}

export function Empty({ title, message, action, onAction }: { title: string; message?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', padding: space.xxl, gap: space.sm }}>
      <T size="bodyLarge" weight="600" align="center">{title}</T>
      {message ? <T tone="muted" align="center">{message}</T> : null}
      {action && onAction ? <Button title={action} onPress={onAction} variant="secondary" style={{ marginTop: space.md }} /> : null}
    </View>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  const { c } = useTheme();
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: c.dangerSoft, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
      <T tone="danger">{message}</T>
    </View>
  );
}

export function Loading() {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
      <ActivityIndicator size="large" color={c.primary} />
    </View>
  );
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginVertical: space.md }} />;
}

/** Label/value line used in totals and detail screens. */
export function KV({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: TextTone }) {
  return (
    <Row style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
      <T tone={strong ? 'default' : 'muted'} weight={strong ? '700' : '400'} size={strong ? 'bodyLarge' : 'body'}>{k}</T>
      <T weight={strong ? '700' : '500'} size={strong ? 'bodyLarge' : 'body'} tone={tone}>{v}</T>
    </Row>
  );
}

/** Pick one option from a short list (wraps). */
export function Chips<K extends string>({ options, value, onChange, label }: { options: { key: K; label: string }[]; value: K | null; onChange: (k: K) => void; label?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <Text style={{ color: c.textMuted, fontSize: font.small, marginBottom: space.xs, fontWeight: '500' }}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => {
          const on = o.key === value;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onChange(o.key)}
              style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: on ? c.primarySoft : c.surface, borderWidth: 1, borderColor: on ? c.primary : c.border }}
            >
              <Text style={{ color: on ? c.primary : c.text, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={{ minHeight: touch, flexDirection: 'row', alignItems: 'center', marginBottom: space.sm }}>
      <View style={{ flex: 1 }}>
        <T>{label}</T>
        {hint ? <T size="caption" tone="muted">{hint}</T> : null}
      </View>
      <View style={{ width: 50, height: 30, borderRadius: 15, backgroundColor: value ? c.primary : c.border, padding: 3, alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' }} />
      </View>
    </Pressable>
  );
}
