/**
 * Selection controls built on Modal: a searchable select field, a typed confirmation dialog
 * for destructive actions, a PIN pad and a simple bar chart.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font, radius, space, touch, useTheme } from '../theme';
import { Button, Field, Row, T } from './ui';

export interface Option<K extends string = string> {
  key: K;
  label: string;
  sub?: string;
}

/** A field that opens a searchable list. */
export function SelectField<K extends string>({ label, value, options, onChange, placeholder, error, searchable = true }: {
  label: string;
  value: K | null;
  options: Option<K>[];
  onChange: (k: K) => void;
  placeholder?: string;
  error?: string | null;
  searchable?: boolean;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value);
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={{ color: c.textMuted, fontSize: font.small, marginBottom: space.xs, fontWeight: '500' }}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder ?? 'not chosen'}`}
        onPress={() => setOpen(true)}
        style={{ minHeight: touch, borderWidth: 1, borderColor: error ? c.danger : c.border, borderRadius: radius.md, backgroundColor: c.surface, justifyContent: 'center', paddingHorizontal: space.md }}
      >
        <Text style={{ color: current ? c.text : c.textMuted, fontSize: font.bodyLarge }}>{current?.label ?? placeholder ?? 'Choose'}</Text>
      </Pressable>
      {error ? <Text style={{ color: c.danger, fontSize: font.small, marginTop: space.xs }}>{error}</Text> : null}
      <PickerModal
        visible={open}
        title={label}
        options={options}
        searchable={searchable}
        onClose={() => setOpen(false)}
        onPick={(k) => {
          onChange(k as K);
          setOpen(false);
        }}
      />
    </View>
  );
}

export function PickerModal({ visible, title, options, onPick, onClose, searchable = true, footer }: {
  visible: boolean;
  title: string;
  options: Option[];
  onPick: (k: string) => void;
  onClose: () => void;
  searchable?: boolean;
  footer?: ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.label.toLowerCase().includes(s) || o.sub?.toLowerCase().includes(s)) : options;
  }, [q, options]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: c.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '85%', paddingBottom: insets.bottom + space.md }}>
          <Row style={{ justifyContent: 'space-between', padding: space.lg }}>
            <T size="title">{title}</T>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12}>
              <T tone="primary" weight="600">Close</T>
            </Pressable>
          </Row>
          {searchable ? (
            <View style={{ paddingHorizontal: space.lg }}>
              <TextInput
                accessibilityLabel="Search"
                placeholder="Search"
                placeholderTextColor={c.textMuted}
                value={q}
                onChangeText={setQ}
                style={{ minHeight: touch, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: space.md, color: c.text, backgroundColor: c.surface, fontSize: font.bodyLarge }}
              />
            </View>
          ) : null}
          <FlatList
            data={shown}
            keyExtractor={(o) => o.key}
            keyboardShouldPersistTaps="handled"
            style={{ marginTop: space.sm }}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => onPick(item.key)}
                style={({ pressed }) => ({ minHeight: 56, justifyContent: 'center', paddingHorizontal: space.lg, backgroundColor: pressed ? c.surfaceAlt : 'transparent', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border })}
              >
                <T>{item.label}</T>
                {item.sub ? <T size="small" tone="muted">{item.sub}</T> : null}
              </Pressable>
            )}
            ListEmptyComponent={<T tone="muted" align="center" style={{ padding: space.xl }}>Nothing matches</T>}
          />
          {footer ? <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

/**
 * Confirmation for destructive or irreversible actions. With `typeToConfirm`, the user must
 * type that word, so a stray tap can never replace data.
 */
export function ConfirmDialog({ visible, title, message, confirmLabel, destructive, typeToConfirm, withReason, onConfirm, onCancel, busy }: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  typeToConfirm?: string;
  withReason?: boolean;
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const { c } = useTheme();
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const ok = (!typeToConfirm || typed.trim().toUpperCase() === typeToConfirm.toUpperCase()) && (!withReason || reason.trim().length >= 3);
  const close = () => {
    setTyped('');
    setReason('');
    onCancel();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: space.xl }}>
        <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space.xl }}>
          <T size="title" style={{ marginBottom: space.sm }}>{title}</T>
          <T tone="muted" style={{ marginBottom: space.lg }}>{message}</T>
          {withReason ? <Field label="Reason (kept in the audit trail)" value={reason} onChangeText={setReason} placeholder="e.g. Wrong customer" /> : null}
          {typeToConfirm ? (
            <Field label={`Type ${typeToConfirm} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
          ) : null}
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button title="Cancel" variant="ghost" onPress={close} />
            <Button
              title={confirmLabel}
              variant={destructive ? 'danger' : 'primary'}
              disabled={!ok}
              loading={busy}
              onPress={() => {
                const r = reason.trim();
                setTyped('');
                setReason('');
                onConfirm(r);
              }}
            />
          </Row>
        </View>
      </View>
    </Modal>
  );
}

/** Numeric keypad for the app PIN. */
export function PinPad({ length, value, onChange, onSubmit }: { length: number; value: string; onChange: (v: string) => void; onSubmit?: (v: string) => void }) {
  const { c } = useTheme();
  const press = (k: string) => {
    if (k === 'del') return onChange(value.slice(0, -1));
    if (value.length >= length) return;
    const next = value + k;
    onChange(next);
    if (next.length === length) onSubmit?.(next);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <View style={{ alignItems: 'center', gap: space.xl }}>
      <Row gap={space.lg} style={{ justifyContent: 'center' }}>
        {Array.from({ length }).map((_, i) => (
          <View key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: i < value.length ? c.primary : c.border }} />
        ))}
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 3 * 84, justifyContent: 'center' }}>
        {keys.map((k, i) =>
          k === '' ? (
            <View key={i} style={{ width: 84, height: 72 }} />
          ) : (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={k === 'del' ? 'Delete' : k}
              onPress={() => press(k)}
              style={({ pressed }) => ({ width: 72, height: 64, margin: 6, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surfaceAlt : c.surface })}
            >
              <Text style={{ fontSize: k === 'del' ? font.body : 26, color: c.text, fontWeight: '500' }}>{k === 'del' ? '⌫' : k}</Text>
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

/** Two-series bar chart in plain Views; values are paise, labels are short. */
export function BarChart({ data, height = 140, format }: {
  data: { label: string; a: number; b?: number }[];
  height?: number;
  format: (v: number) => string;
}) {
  const { c } = useTheme();
  const max = Math.max(1, ...data.flatMap((d) => [d.a, d.b ?? 0]));
  return (
    <View accessible accessibilityLabel={data.map((d) => `${d.label}: ${format(d.a)}`).join(', ')}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: space.sm }}>
        {data.map((d) => (
          <View key={d.label} style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }}>
            <View style={{ width: '40%', height: Math.max(2, (Math.max(0, d.a) / max) * height), backgroundColor: c.chartA, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
            {d.b !== undefined ? (
              <View style={{ width: '40%', height: Math.max(2, (Math.max(0, d.b) / max) * height), backgroundColor: c.chartB, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
            ) : null}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
        {data.map((d) => (
          <T key={d.label} size="caption" tone="muted" align="center" style={{ flex: 1 }}>{d.label}</T>
        ))}
      </View>
    </View>
  );
}

export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <Row gap={space.lg} style={{ marginTop: space.sm }}>
      {items.map((i) => (
        <Row key={i.label} gap={space.xs}>
          <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: i.color }} />
          <T size="caption" tone="muted">{i.label}</T>
        </Row>
      ))}
    </Row>
  );
}
