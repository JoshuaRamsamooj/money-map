import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Card, T, type IconName } from './ui';
import { money, shortDate } from '@/lib/format';
import type { BudgetKind, BudgetPeriodStatus } from '@/lib/types';
import { colors, font, radius, space } from '@/theme';

type Status = BudgetPeriodStatus['status'];

/** Status always ships with an icon and a label, never color alone. */
export const STATUS: Record<Status, { label: string; tone: 'success' | 'warning' | 'danger' | 'primary'; color: string; icon: IconName }> = {
  ok: { label: 'On track', tone: 'success', color: colors.success, icon: 'checkmark-circle' },
  warning: { label: 'Watch it', tone: 'warning', color: colors.warning, icon: 'alert-circle' },
  over: { label: 'Over budget', tone: 'danger', color: colors.danger, icon: 'close-circle' },
  pending: { label: 'Coming in', tone: 'primary', color: colors.primary, icon: 'time-outline' },
  short: { label: 'Came up short', tone: 'danger', color: colors.danger, icon: 'close-circle' },
};

export function statusMeta(status: Status, kind: BudgetKind = 'expense') {
  // For income, "ok" means everything expected has arrived.
  return kind === 'income' && status === 'ok' ? { ...STATUS.ok, label: 'Received' } : STATUS[status];
}

export function StatusBadge({ status, kind }: { status: Status; kind?: BudgetKind }) {
  const s = statusMeta(status, kind);
  return <Badge label={s.label} tone={s.tone} icon={s.icon} />;
}

/**
 * How much of the budget is used (or, for income, has arrived). Spending budgets get a tick where
 * spending "should" be by today if it were spread evenly; pay arrives in lumps, so income doesn't.
 * Bar color follows the budget until it needs attention.
 */
export function BudgetBar({
  p,
  color,
  height = 10,
  kind = 'expense',
}: {
  p: Pick<BudgetPeriodStatus, 'status' | 'progress' | 'daysElapsed' | 'daysTotal'>;
  color: string;
  height?: number;
  kind?: BudgetKind;
}) {
  const fill = p.status === 'ok' || p.status === 'pending' ? color : STATUS[p.status].color;
  const pace = kind === 'expense' && p.daysElapsed > 0 && p.daysElapsed < p.daysTotal ? p.daysElapsed / p.daysTotal : null;
  return (
    <View style={{ height: height + 6, justifyContent: 'center' }}>
      <View style={{ height, borderRadius: height, backgroundColor: '#EEF0F5', overflow: 'hidden' }}>
        <View style={{ width: `${Math.max(0, Math.min(1, p.progress)) * 100}%`, height: '100%', backgroundColor: fill, borderRadius: height }} />
      </View>
      {pace !== null && (
        <View
          accessibilityLabel="Where spending would be today at an even pace"
          style={{ position: 'absolute', left: `${pace * 100}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: colors.text, borderRadius: 1, opacity: 0.55 }}
        />
      )}
    </View>
  );
}

/**
 * One budget's card on the Budgets screen, for the current period or a past month, so both look
 * the same: what was spent (or received) against the limit, a bar, and what's left or over.
 */
export function BudgetCardView({
  icon,
  color,
  name,
  subtitle,
  kind,
  bar,
  shown,
  limit,
  left,
  leftColor,
  aside,
  footer,
  onPress,
}: {
  icon: string;
  color: string;
  name: string;
  subtitle: string;
  kind: BudgetKind;
  bar: Pick<BudgetPeriodStatus, 'status' | 'progress' | 'daysElapsed' | 'daysTotal'>;
  shown: number;
  limit: number;
  left: string;
  leftColor?: string;
  aside: string;
  footer: string;
  onPress: () => void;
}) {
  const income = kind === 'income';
  return (
    <Card onPress={onPress} style={{ minHeight: income ? 180 : 200 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: `${color}1F`, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 24 }}>{icon}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="h3" numberOfLines={1}>{name}</T>
          <T variant="caption" numberOfLines={1}>{subtitle}</T>
        </View>
        <StatusBadge status={bar.status} kind={kind} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: space.lg }}>
        <T variant="h1" style={font.numeric}>{money(shown)}</T>
        <T variant="caption">{income ? 'received of' : 'of'} {money(limit, { whole: limit % 100 === 0 })}</T>
      </View>
      <View style={{ marginTop: space.sm, gap: 6 }}>
        <BudgetBar p={bar} color={color} kind={kind} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="caption" color={leftColor}>{left}</T>
          <T variant="caption">{aside}</T>
        </View>
      </View>

      <View style={{ flex: 1 }} />
      <T variant="caption" numberOfLines={1} style={{ marginTop: space.lg, fontSize: 12 }}>{footer}</T>
    </Card>
  );
}

/** A headline amount for summary cards (the monthly plan, a month's result). */
export function Figure({ label, cents, color, suffix, hint }: { label: string; cents: number; color?: string; suffix?: string; hint?: string }) {
  return (
    <View>
      <T variant="caption">{label}</T>
      <T variant="h2" color={color} style={font.numeric}>
        {money(cents)}
        {suffix ? <Text style={{ fontSize: 13, fontWeight: '400', color: colors.textMuted }}>{suffix}</Text> : null}
      </T>
      {hint ? <T variant="caption" style={{ fontSize: 12 }}>{hint}</T> : null}
    </View>
  );
}

/**
 * How a month's leftover follows from going over budget: what would have been left on budget,
 * minus the overspend. Null when spending stayed on budget.
 */
export function overspendNote(p: { leftover: number; overspend: number }) {
  if (p.overspend <= 0) return null;
  return `${money(p.leftover + p.overspend)} if spending had stayed on budget, minus ${money(p.overspend)} over budget`;
}

/**
 * Recent periods against the budget line: net spending, or income received against what was
 * expected. Periods that need attention (over budget, or income that came up short once the period
 * ended) get an icon. Tapping a period selects it.
 */
export function BudgetHistoryBars({
  items,
  amount,
  color,
  selected,
  onSelect,
  kind = 'expense',
  today,
  height = 120,
}: {
  /** `amount` per item: the budget each period had (it can change); defaults to `amount`. */
  items: { start: string; end: string; net: number; amount?: number }[];
  amount: number;
  color: string;
  selected: string;
  onSelect: (start: string) => void;
  kind?: BudgetKind;
  /** YYYY-MM-DD; income periods can only come up short once they've ended. */
  today: string;
  height?: number;
}) {
  const income = kind === 'income';
  const flagged = (i: { end: string; net: number; amount?: number }) => {
    const limit = i.amount ?? amount;
    return income ? i.net < limit && i.end < today : i.net > limit;
  };
  const max = Math.max(amount, ...items.map((i) => i.net), 1) * 1.08;
  const line = height - (amount / max) * height;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: space.md }}>
        <View style={{ width: 16, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: colors.textMuted }} />
        <T variant="caption" style={{ fontSize: 12 }}>{income ? 'Expected' : 'Budget'} {money(amount, { whole: amount % 100 === 0 })}</T>
        <Ionicons name="alert-circle" size={12} color={colors.danger} style={{ marginLeft: space.sm }} />
        <T variant="caption" style={{ fontSize: 12 }}>{income ? 'Came up short' : 'Over budget'}</T>
      </View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
        {/* Budget line: recessive, behind the bars. */}
        <View style={{ position: 'absolute', left: 0, right: 0, top: line, borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong }} />
        {items.map((i) => {
          const active = i.start === selected;
          const over = flagged(i);
          const h = Math.max(2, (Math.max(i.net, 0) / max) * height);
          return (
            <Pressable
              key={i.start}
              onPress={() => onSelect(i.start)}
              accessibilityLabel={`${shortDate(i.start)}: ${money(i.net)} ${income ? 'received' : 'spent'}${over ? (income ? ', short' : ', over budget') : ''}`}
              style={({ hovered }: any) => [{ flex: 1, height, justifyContent: 'flex-end', alignItems: 'center', borderRadius: radius.sm }, hovered && !active && { backgroundColor: colors.surfaceAlt }]}
            >
              {(active || over) && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: 4 }}>
                  {over && <Ionicons name="alert-circle" size={11} color={colors.danger} />}
                  {active && <T variant="caption" style={{ fontSize: 11, fontWeight: '700' }} color={colors.text}>{money(i.net, { whole: true, compact: true })}</T>}
                </View>
              )}
              <View style={{ width: '56%', maxWidth: 28, height: h, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: color, opacity: active ? 1 : 0.45 }} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 2, marginTop: space.xs }}>
        {items.map((i) => (
          <T key={i.start} variant="caption" center style={{ flex: 1, fontSize: 11, fontWeight: i.start === selected ? '700' : '400' }} color={i.start === selected ? colors.text : colors.textMuted}>
            {shortDate(i.start).replace(/, \d{4}$/, '')}
          </T>
        ))}
      </View>
    </View>
  );
}
