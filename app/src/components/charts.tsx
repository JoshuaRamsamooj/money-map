import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { colors, radius, space } from '@/theme';
import { money, monthLabel } from '@/lib/format';
import { T } from './ui';

/** Ring chart. Segments are drawn clockwise from 12 o'clock. */
export function Donut({
  segments,
  size = 160,
  thickness = 18,
  children,
}: {
  segments: { value: number; color: string }[];
  size?: number;
  thickness?: number;
  children?: ReactNode;
}) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  const gap = total > 0 && segments.filter((s) => s.value > 0).length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Rotate the whole SVG so segments start at 12 o'clock. Rotating via a <G> emits an
          invalid `transform-origin` DOM attribute on web. */}
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#EEF0F5" strokeWidth={thickness} fill="none" />
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s, i) => {
              const len = (s.value / total) * c;
              const el = (
                <Circle
                  key={i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  stroke={s.color}
                  strokeWidth={thickness}
                  fill="none"
                  strokeDasharray={`${Math.max(len - gap, 0.01)} ${c}`}
                  strokeDashoffset={-offset}
                  strokeLinecap="butt"
                />
              );
              offset += len;
              return el;
            })}
      </Svg>
      {children}
    </View>
  );
}

/** Income vs spending per month. Tapping a month selects it. */
export function CashflowBars({
  months,
  selected,
  onSelect,
  height = 180,
}: {
  months: { month: string; income: number; expenses: number }[];
  selected?: string;
  onSelect?: (m: string) => void;
  height?: number;
}) {
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expenses]));
  const ticks = [max, max / 2, 0];
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ height, justifyContent: 'space-between', paddingRight: space.sm, marginBottom: 24 }}>
        {ticks.map((t, i) => (
          <T key={i} variant="caption" style={{ fontSize: 10 }} color={colors.textSubtle}>
            {money(Math.round(t), { compact: true, whole: true })}
          </T>
        ))}
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end' }}>
        {months.map((m) => {
          const active = m.month === selected;
          return (
            <Pressable
              key={m.month}
              onPress={() => onSelect?.(m.month)}
              style={({ hovered }: any) => [{ flex: 1, alignItems: 'center', borderRadius: radius.md, paddingTop: 6 }, (active || hovered) && { backgroundColor: active ? colors.primarySoft : colors.surfaceAlt }]}
            >
              <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                <View style={{ width: 12, height: Math.max(2, (m.income / max) * height), backgroundColor: colors.success, borderRadius: 4, opacity: active || !selected ? 1 : 0.55 }} />
                <View style={{ width: 12, height: Math.max(2, (m.expenses / max) * height), backgroundColor: '#FB7185', borderRadius: 4, opacity: active || !selected ? 1 : 0.55 }} />
              </View>
              <T variant="caption" style={{ fontSize: 11, marginTop: 6, marginBottom: 6, fontWeight: active ? '700' : '400' }} color={active ? colors.primary : colors.textMuted}>
                {monthLabel(m.month)}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
      {items.map((i) => (
        <View key={i.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: i.color }} />
          <T variant="caption">{i.label}</T>
        </View>
      ))}
    </View>
  );
}
