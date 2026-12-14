import { Pressable, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Divider, EmptyState, ErrorView, Grid, Loading, SectionTitle, StackedBar, T, confirm } from './ui';
import { BudgetCardView, Figure, STATUS, StatusBadge, overspendNote } from './BudgetBits';
import { api } from '@/lib/api';
import { openDetail } from '@/lib/navigation';
import { useApiMutation, useMonthPreview } from '@/lib/queries';
import { categoryMeta, dateRange, money, monthEnd, periodMeta, relativeTime } from '@/lib/format';
import type { MonthPreview } from '@/lib/types';
import { colors, font, radius, space } from '@/theme';

type Row = MonthPreview['budgets'][number];

/**
 * A past month, laid out like the current one: a summary card, then each budget's card as it was
 * that month, spending no budget covers, and whether the leftover went into buckets.
 */
export function MonthReview({ month, onClose }: { month: string; onClose: (month: string) => void }) {
  const q = useMonthPreview(month);

  if (q.isLoading && !q.data) return <Loading />;
  if (q.error || !q.data) return <ErrorView error={q.error} onRetry={q.refetch} />;
  const p = q.data;
  const income = p.budgets.filter((b) => b.kind === 'income');
  const spending = p.budgets.filter((b) => b.kind !== 'income');
  const short = p.label.split(' ')[0];
  const counts = { ok: 0, warning: 0, over: 0 };
  spending.forEach((b) => {
    if (b.status === 'ok' || b.status === 'warning' || b.status === 'over') counts[b.status]++;
  });

  return (
    <>
      <MonthSummaryCard p={p} onClose={() => onClose(month)} />

      {income.length > 0 && (
        <>
          <SectionTitle title={`Income (${income.length})`} />
          <Grid min={300}>
            {income.map((b) => <MonthBudgetCard key={b.id} b={b} p={p} />)}
          </Grid>
        </>
      )}

      <SectionTitle title={`Spending${spending.length ? ` (${spending.length})` : ''}`} />
      {spending.length > 0 && (
        <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap', marginTop: -space.xs, marginBottom: space.md }}>
          {(['ok', 'warning', 'over'] as const).map((s) => (
            <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <StatusBadge status={s} />
              <T variant="bodyStrong" style={font.numeric}>{counts[s]}</T>
            </View>
          ))}
        </View>
      )}
      {spending.length === 0 && p.spending.unbudgeted.length === 0 ? (
        <Card>
          <EmptyState icon="pie-chart-outline" title={`No spending budgets in ${short}`} />
        </Card>
      ) : (
        spending.length > 0 && (
          <Grid min={300}>
            {spending.map((b) => <MonthBudgetCard key={b.id} b={b} p={p} />)}
          </Grid>
        )
      )}
      {p.spending.unbudgeted.length > 0 && (
        <Card style={{ marginTop: spending.length ? 0 : space.lg }}>
          <UnbudgetedRow p={p} />
        </Card>
      )}
      <T variant="caption" style={{ marginTop: space.sm }}>
        Budgets are shown as they were in {short}. Weekly, quarterly and yearly budgets are converted to a monthly amount.
      </T>
    </>
  );
}

/** The month's result in the same shape as the current month's plan card. */
function MonthSummaryCard({ p, onClose }: { p: MonthPreview; onClose: () => void }) {
  const reopen = useApiMutation(() => api(`/budgets/months/${p.month}/close`, { method: 'DELETE' }));
  const short = p.label.split(' ')[0];
  const note = overspendNote(p);
  const spentShare = p.income.received > 0 ? Math.round((p.spending.actual / p.income.received) * 100) : null;

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <T variant="overline">{p.label}</T>
          <T variant="caption" style={{ marginTop: 2 }}>What came in and went out, against the budgets you had then</T>
        </View>
        {p.closed ? (
          <Badge label="Closed" tone="success" icon="checkmark-circle" />
        ) : p.ended ? (
          <Badge label="Not closed yet" tone="warning" icon="time-outline" />
        ) : (
          <Badge label="In progress" tone="primary" icon="time-outline" />
        )}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl, marginTop: space.lg }}>
        <Figure label="Income received" cents={p.income.received} hint={p.income.expected ? `Expected ${money(p.income.expected)}` : 'No income budget set'} />
        <Figure
          label="Spending"
          cents={p.spending.actual}
          hint={[
            p.spending.planned !== null ? `Budgeted ${money(p.spending.planned)}` : 'No spending budgets',
            p.spending.unbudgetedTotal ? `${money(p.spending.unbudgetedTotal)} unbudgeted` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        />
        <Figure
          label={p.leftover >= 0 ? 'Left over' : 'Spent more than came in'}
          cents={Math.abs(p.leftover)}
          color={p.leftover >= 0 ? colors.success : colors.danger}
        />
      </View>

      <View style={{ marginTop: space.lg, gap: 6 }}>
        <StackedBar
          height={12}
          segments={
            p.leftover >= 0
              ? [{ value: p.spending.actual, color: colors.primary }, { value: p.leftover, color: '#A7F3D0' }]
              : [{ value: p.income.received, color: colors.primary }, { value: -p.leftover, color: colors.danger }]
          }
        />
        <T variant="caption" style={{ fontSize: 12 }}>
          {p.leftover >= 0
            ? `You spent ${spentShare ?? 0}% of what came in, leaving ${money(p.leftover)}.`
            : `You spent ${money(-p.leftover)} more than came in.`}
          {note ? ` That's ${note}.` : ''}
        </T>
      </View>

      <Divider style={{ marginVertical: space.lg }} />
      {p.closed ? (
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <T variant="label">Where the leftover went</T>
              <T variant="caption" style={{ fontSize: 12 }}>
                Closed{p.closed.userName ? ` by ${p.closed.userName.split(' ')[0]}` : ''} · {relativeTime(p.closed.createdAt)}
              </T>
            </View>
            <Button
              title="Undo close"
              size="sm"
              variant="ghost"
              icon="arrow-undo-outline"
              loading={reopen.isPending}
              onPress={() => confirm(`Reopen ${p.label}?`, 'The money closing it moved into or out of buckets goes back to how it was.', () => reopen.mutate(), 'Reopen')}
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {p.closed.moves.map((m) => {
              const b = p.buckets.find((x) => x.id === m.bucketId);
              return (
                <View key={m.bucketId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
                  {b && <Text style={{ fontSize: 12 }}>{b.icon}</Text>}
                  <T variant="caption" style={[{ fontSize: 12 }, font.numeric]} color={m.amount > 0 ? colors.success : colors.text}>
                    {m.name} {money(m.amount, { sign: true })}
                  </T>
                </View>
              );
            })}
            {(() => {
              // Whatever didn't move into a bucket stayed Unassigned.
              const kept = p.closed.leftover - p.closed.moves.reduce((t, m) => t + m.amount, 0);
              return (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12 }}>🗂️</Text>
                  <T variant="caption" style={[{ fontSize: 12 }, font.numeric]}>Unassigned {money(kept, { sign: true })}</T>
                </View>
              );
            })()}
          </View>
        </View>
      ) : p.ended ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <T variant="label">Where the leftover goes</T>
            <T variant="caption" style={{ fontSize: 12 }}>Close {short} to split it into your buckets</T>
          </View>
          <Button title={`Close ${short}`} icon="git-merge-outline" size="sm" onPress={onClose} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Ionicons name="time-outline" size={15} color={colors.textMuted} />
          <T variant="caption">{`You can close ${short} once it's over.`}</T>
        </View>
      )}
    </Card>
  );
}

/** A budget's card for a past month, using the amount it had then (converted to a month). */
function MonthBudgetCard({ b, p }: { b: Row; p: MonthPreview }) {
  const income = b.kind === 'income';
  const remaining = b.monthly - b.actual;
  let left: string;
  if (income) left = remaining > 0 ? `${money(remaining)} ${p.ended ? 'short' : 'still to come'}` : remaining < 0 ? `${money(-remaining)} more than expected` : 'All received';
  else left = remaining >= 0 ? `${money(remaining)} under budget` : `${money(-remaining)} over budget`;
  const leftColor = !income && remaining < 0 ? STATUS.over.color : income && b.status === 'short' ? STATUS.short.color : undefined;
  const period = b.period === 'monthly' ? 'Monthly' : `${periodMeta(b.period).label} ${money(b.amount, { whole: b.amount % 100 === 0 })}`;
  return (
    <BudgetCardView
      icon={b.icon}
      color={b.color}
      name={b.name}
      subtitle={`${period} · ${dateRange(p.start, p.end)}`}
      kind={b.kind}
      bar={{ status: b.status, progress: b.monthly ? b.actual / b.monthly : 0, daysElapsed: 1, daysTotal: 1 }}
      shown={income ? b.actual : Math.max(b.actual, 0)}
      limit={b.monthly}
      left={left}
      leftColor={leftColor}
      aside={p.ended ? 'Month ended' : 'In progress'}
      footer={`${income ? 'Everything categorized as Income' : b.categories.length ? b.categories.join(', ') : 'All spending'}${!income && b.refunded > 0 ? ` · ${money(b.refunded)} refunded` : ''}`}
      onPress={() => openDetail(`/budgets/${b.id}?at=${monthEnd(p.month)}`)}
    />
  );
}

/** Spending in categories no budget covers. It still counts toward the month's spending. */
function UnbudgetedRow({ p }: { p: MonthPreview }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: `${colors.unassigned}26`, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 18 }}>❔</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="bodyStrong" style={{ fontSize: 14 }}>Unbudgeted</T>
          <T variant="caption" style={{ fontSize: 12 }}>No budget covers these, but they count toward spending</T>
        </View>
        <T variant="bodyStrong" style={[{ fontSize: 14 }, font.numeric]}>{money(p.spending.unbudgetedTotal)}</T>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: 48 }}>
        {p.spending.unbudgeted.map((u) => {
          const m = categoryMeta(u.category);
          return (
            <Pressable
              key={u.category}
              onPress={() => router.navigate(`/activity?category=${encodeURIComponent(u.category)}&month=${p.month}&direction=out&t=${Date.now()}` as Href)}
              style={({ hovered }: any) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: hovered ? colors.border : colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 })}
            >
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: m.color }} />
              <T variant="caption" style={[{ fontSize: 12 }, font.numeric]}>{u.category} {money(u.amount)}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export { UnbudgetedRow };
