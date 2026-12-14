import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { openDetail } from '@/lib/navigation';
import { Badge, Banner, Button, Card, Divider, EmptyState, ErrorView, Grid, IconButton, Loading, Screen, SectionTitle, StackedBar, T, useResponsive } from '@/components/ui';
import { BudgetCardView, Figure, STATUS, StatusBadge } from '@/components/BudgetBits';
import { BudgetFormSheet } from '@/components/BudgetFormSheet';
import { ReconcileRefundsSheet } from '@/components/ReconcileRefundsSheet';
import { CloseMonthSheet } from '@/components/CloseMonthSheet';
import { LeftoverSharesSheet } from '@/components/LeftoverSharesSheet';
import { MonthReview, UnbudgetedRow } from '@/components/MonthReview';
import { useBudgets, useMonthPreview, useMonths, useUnmatchedRefunds } from '@/lib/queries';
import { currentMonth, dateRange, money, monthLabel, periodMeta, shiftMonth } from '@/lib/format';
import type { Budget, BudgetKind, BudgetPlan, LeftoverPlan, MonthsResponse } from '@/lib/types';
import { colors, font, radius, space } from '@/theme';

export default function BudgetsScreen() {
  const q = useBudgets();
  const unmatched = useUnmatchedRefunds();
  const { isWide } = useResponsive();
  const [creating, setCreating] = useState<BudgetKind | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [monthOffset, setMonthOffset] = useState(0);
  const months = useMonths();
  const thisMonth = currentMonth();
  const month = shiftMonth(thisMonth, monthOffset);
  const thisMonthPreview = useMonthPreview(thisMonth);

  const sheets = (
    <>
      <BudgetFormSheet visible={!!creating} onClose={() => setCreating(null)} initialKind={creating ?? 'expense'} />
      <ReconcileRefundsSheet visible={reconciling} onClose={() => setReconciling(false)} />
      <CloseMonthSheet
        visible={!!closing}
        month={closing}
        onClose={() => setClosing(null)}
        onEditShares={() => {
          setClosing(null);
          setSharing(true);
        }}
      />
      <LeftoverSharesSheet visible={sharing} onClose={() => setSharing(false)} />
    </>
  );
  const picker = <MonthPicker month={month} offset={monthOffset} earliest={months.data?.earliest ?? null} onChange={setMonthOffset} />;

  if (monthOffset !== 0) {
    return (
      <Screen title="Budgets" subtitle="How each month went against its budgets">
        {picker}
        <MonthReview month={month} onClose={setClosing} />
        {sheets}
      </Screen>
    );
  }

  if (q.isLoading) return <Screen title="Budgets"><Loading /></Screen>;
  if (q.error || !q.data) return <Screen title="Budgets"><ErrorView error={q.error} onRetry={q.refetch} /></Screen>;
  const { budgets, plan } = q.data;
  const income = budgets.filter((b) => b.kind === 'income');
  const spending = budgets.filter((b) => b.kind !== 'income');
  const refunds = unmatched.data?.refunds ?? [];
  const counts = { ok: 0, warning: 0, over: 0 };
  spending.forEach((b) => {
    if (b.current.status === 'ok' || b.current.status === 'warning' || b.current.status === 'over') counts[b.current.status]++;
  });

  return (
    <Screen
      title="Budgets"
      subtitle="Spending limits and expected income that reset every week, month or year"
      onRefresh={() => {
        q.refetch();
        unmatched.refetch();
      }}
      refreshing={q.isRefetching}
      actions={
        <>
          {isWide && <Button title="Expected income" icon="add" variant="secondary" onPress={() => setCreating('income')} />}
          <Button title={isWide ? 'New budget' : 'New'} icon="add" onPress={() => setCreating('expense')} />
        </>
      }
    >
      {picker}
      {months.data?.pending && (
        <Banner
          tone={months.data.pending.leftover >= 0 ? 'success' : 'warning'}
          icon="calendar-outline"
          title={`${months.data.pending.label.split(' ')[0]} is over: ${months.data.pending.leftover >= 0 ? `${money(months.data.pending.leftover)} left over` : `${money(-months.data.pending.leftover)} more spent than came in`}`}
          message={
            months.data.pending.overspend > 0
              ? `Spending went ${money(months.data.pending.overspend)} over budget. Close the month to split the leftover into your buckets and choose which buckets pay for the overspending.`
              : 'Close the month to split the leftover into your buckets.'
          }
          action={<Button title={`Close ${months.data.pending.label.split(' ')[0]}`} size="sm" variant="secondary" onPress={() => setClosing(months.data!.pending!.month)} />}
        />
      )}
      {refunds.length > 0 && (
        <Banner
          tone="primary"
          icon="return-down-back-outline"
          title={`${refunds.length} refund${refunds.length === 1 ? '' : 's'} not matched to a purchase`}
          message={`${money(refunds.reduce((s, r) => s + r.transaction.amount, 0))} came back. Match each refund to its purchase so budgets credit it to the period you bought it in.`}
          action={<Button title="Match" size="sm" variant="secondary" onPress={() => setReconciling(true)} />}
        />
      )}

      {budgets.length === 0 ? (
        <Card>
          <EmptyState
            icon="pie-chart-outline"
            title="Create your first budget"
            message="Pick a limit and how often it resets: weekly groceries, a monthly eating-out budget, or a yearly cap on everything. Add your expected income to check it covers them."
            action={
              <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button title="New budget" icon="add" onPress={() => setCreating('expense')} />
                <Button title="Expected income" icon="cash-outline" variant="secondary" onPress={() => setCreating('income')} />
              </View>
            }
          />
        </Card>
      ) : (
        <>
          <PlanCard plan={plan} leftoverPlan={q.data.leftoverPlan} onAddIncome={() => setCreating('income')} onEditShares={() => setSharing(true)} />

          <SectionTitle
            title={`Income${income.length ? ` (${income.length})` : ''}`}
            action={income.length > 0 ? <Button title="Add" size="sm" variant="ghost" icon="add" onPress={() => setCreating('income')} /> : undefined}
          />
          {income.length === 0 ? (
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
                <Ionicons name="cash-outline" size={22} color={colors.success} />
                <T variant="caption" style={{ flex: 1, minWidth: 200 }}>
                  Add the pay and other income you expect each period. You'll see what has arrived so far, and whether it covers your spending budgets.
                </T>
                <Button title="Add expected income" size="sm" variant="secondary" onPress={() => setCreating('income')} />
              </View>
            </Card>
          ) : (
            <Grid min={300}>
              {income.map((b) => (
                <BudgetCard key={b.id} budget={b} />
              ))}
            </Grid>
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
          {spending.length === 0 ? (
            <Card>
              <EmptyState icon="pie-chart-outline" title="No spending limits yet" action={<Button title="New budget" icon="add" onPress={() => setCreating('expense')} />} />
            </Card>
          ) : (
            <Grid min={300}>
              {spending.map((b) => (
                <BudgetCard key={b.id} budget={b} />
              ))}
            </Grid>
          )}
          {/* Spending no budget covers still counts toward the month. */}
          {thisMonthPreview.data && thisMonthPreview.data.spending.unbudgeted.length > 0 && (
            <Card style={{ marginTop: spending.length ? 0 : space.lg }}>
              <UnbudgetedRow p={thisMonthPreview.data} />
            </Card>
          )}

          {months.data && months.data.closes.length > 0 && <ClosedMonths data={months.data} onOpen={(m) => setMonthOffset(monthsBetween(thisMonth, m))} />}
        </>
      )}

      {sheets}
    </Screen>
  );
}

/** Does expected income cover the spending budgets? Everything per month, so different periods compare. */
function PlanCard({
  plan,
  leftoverPlan,
  onAddIncome,
  onEditShares,
}: {
  plan: BudgetPlan;
  leftoverPlan: LeftoverPlan;
  onAddIncome: () => void;
  onEditShares: () => void;
}) {
  const notes: string[] = [];
  if (plan.umbrella) {
    notes.push(
      `${plan.umbrella.names.join(' and ')} cover${plan.umbrella.names.length === 1 ? 's' : ''} all spending (${money(plan.umbrella.monthly, { whole: true })}/mo), so your category budgets (${money(plan.umbrella.categoryMonthly, { whole: true })}/mo) aren't added on top. The larger of the two counts.`,
    );
  }
  for (const o of plan.overlaps) {
    notes.push(`${o.names[0]} and ${o.names[1]} both include ${o.categories.join(', ')}, so that spending is planned twice.`);
  }
  const surplusColor = plan.covered ? colors.success : colors.danger;

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <T variant="overline">Monthly plan</T>
          <T variant="caption" style={{ marginTop: 2 }}>Every budget converted to a monthly amount</T>
        </View>
        {plan.hasIncome ? (
          plan.covered ? (
            <Badge label="Budgets covered" tone="success" icon="checkmark-circle" />
          ) : (
            <Badge label="Not covered" tone="danger" icon="close-circle" />
          )
        ) : (
          <Badge label="No income set" tone="neutral" icon="help-circle-outline" />
        )}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl, marginTop: space.lg }}>
        <Figure label="Expected income" cents={plan.income} suffix="/mo" />
        <Figure label="Spending budgets" cents={plan.expenses} suffix="/mo" />
        {plan.hasIncome && <Figure label={plan.covered ? 'Left over' : 'Short by'} cents={Math.abs(plan.surplus)} color={surplusColor} suffix="/mo" />}
      </View>

      {plan.hasIncome ? (
        <View style={{ marginTop: space.lg, gap: 6 }}>
          {/* Spending budgets as a share of expected income; the remainder is what's left over. */}
          <StackedBar
            height={12}
            segments={
              plan.covered
                ? [{ value: plan.expenses, color: colors.primary }, { value: plan.surplus, color: '#A7F3D0' }]
                : [{ value: plan.income, color: colors.primary }, { value: -plan.surplus, color: colors.danger }]
            }
          />
          <T variant="caption" style={{ fontSize: 12 }}>
            {plan.covered
              ? `Your spending budgets use ${plan.income > 0 ? Math.round((plan.expenses / plan.income) * 100) : 0}% of the income you expect, leaving ${money(plan.surplus)} a month for savings and buckets.`
              : `Your spending budgets are ${money(-plan.surplus)} a month more than the income you expect. Lower a limit or check your income budgets.`}
          </T>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg, backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space.md, flexWrap: 'wrap' }}>
          <T variant="caption" style={{ flex: 1, minWidth: 200 }}>Add the income you expect to see whether it covers your {money(plan.expenses, { whole: true })}/mo of spending budgets.</T>
          <Button title="Add income" size="sm" icon="add" onPress={onAddIncome} />
        </View>
      )}

      {plan.covered && plan.surplus > 0 && leftoverPlan.bucketCount > 0 && (
        <>
          <Divider style={{ marginVertical: space.lg }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <T variant="label">Where the leftover goes</T>
              <T variant="caption" style={{ fontSize: 12 }}>Split into buckets when you close each month</T>
            </View>
            <Button title={leftoverPlan.shares.length ? 'Edit' : 'Set up'} size="sm" variant="ghost" icon="pie-chart-outline" onPress={onEditShares} />
          </View>
          {leftoverPlan.shares.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space.sm }}>
              {leftoverPlan.shares.map((sh) => (
                <View key={sh.bucketId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12 }}>{sh.icon}</Text>
                  <T variant="caption" style={[{ fontSize: 12 }, font.numeric]}>{sh.name} {sh.percent}% · {money(sh.amount, { whole: true })}</T>
                </View>
              ))}
              {leftoverPlan.unassignedPercent > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12 }}>🗂️</Text>
                  <T variant="caption" style={[{ fontSize: 12 }, font.numeric]}>Unassigned {leftoverPlan.unassignedPercent}% · {money(leftoverPlan.keptUnassigned, { whole: true })}</T>
                </View>
              )}
            </View>
          ) : (
            <T variant="caption" style={{ marginTop: space.sm }}>Choose what share of the leftover each bucket gets, e.g. 40% to your emergency fund.</T>
          )}
        </>
      )}

      {notes.map((n) => (
        <View key={n} style={{ flexDirection: 'row', gap: 6, marginTop: space.md, alignItems: 'flex-start' }}>
          <Ionicons name="information-circle-outline" size={15} color={colors.textMuted} style={{ marginTop: 1 }} />
          <T variant="caption" style={{ flex: 1, fontSize: 12 }}>{n}</T>
        </View>
      ))}
    </Card>
  );
}

function BudgetCard({ budget: b }: { budget: Budget }) {
  const p = b.current;
  const income = b.kind === 'income';
  const back = p.refunded + p.credits;
  let left: string;
  if (income) left = p.remaining > 0 ? `${money(p.remaining)} still to come` : p.remaining < 0 ? `${money(-p.remaining)} more than expected` : 'All received';
  else left = p.remaining >= 0 ? `${money(p.remaining)} left` : `${money(-p.remaining)} over`;
  const leftColor = !income && p.remaining < 0 ? STATUS.over.color : income && p.status === 'short' ? STATUS.short.color : undefined;
  return (
    <BudgetCardView
      icon={b.icon}
      color={b.color}
      name={b.name}
      subtitle={`${periodMeta(b.period).label} · ${dateRange(p.start, p.end)}`}
      kind={b.kind}
      bar={p}
      shown={income ? p.received : Math.max(p.net, 0)}
      limit={b.amount}
      left={left}
      leftColor={leftColor}
      aside={`${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left`}
      footer={`${income ? 'Everything categorized as Income' : b.categories.length ? b.categories.join(', ') : 'All spending'}${!income && back > 0 ? ` · ${money(back)} refunded` : ''}`}
      onPress={() => openDetail(`/budgets/${b.id}`)}
    />
  );
}

const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

/** Step through months: the current month shows live budgets, earlier months a review. */
function MonthPicker({ month, offset, earliest, onChange }: { month: string; offset: number; earliest: string | null; onChange: (offset: number) => void }) {
  const canGoBack = earliest !== null && month > earliest;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.lg }}>
      <IconButton icon="chevron-back" onPress={() => canGoBack && onChange(offset - 1)} label="Previous month" bg={colors.surface} color={canGoBack ? colors.text : colors.border} />
      <View style={{ flex: 1, alignItems: 'center' }}>
        <T variant="bodyStrong">{monthLabel(month, true)}</T>
        <T variant="caption">{offset === 0 ? 'This month' : offset === -1 ? 'Last month' : `${-offset} months ago`}</T>
      </View>
      <IconButton icon="chevron-forward" onPress={() => offset < 0 && onChange(offset + 1)} label="Next month" bg={colors.surface} color={offset < 0 ? colors.text : colors.border} />
    </View>
  );
}

function ClosedMonths({ data, onOpen }: { data: MonthsResponse; onOpen: (month: string) => void }) {
  return (
    <>
      <SectionTitle title="Closed months" />
      <Card padded={false}>
        {data.closes.map((c, i) => (
          <View key={c.id}>
            {i > 0 && <Divider />}
            <Pressable
              onPress={() => onOpen(c.month)}
              style={({ hovered }: any) => [{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg }, hovered && { backgroundColor: colors.surfaceAlt }]}
            >
              <Ionicons name="calendar-outline" size={20} color={colors.success} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T variant="bodyStrong">{monthLabel(c.month, true)}</T>
                <T variant="caption" numberOfLines={1}>
                  {c.moves.length ? c.moves.map((m) => `${m.name} ${money(m.amount, { sign: true, whole: true })}`).join(' · ') : 'Nothing moved'}
                </T>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T variant="bodyStrong" style={font.numeric} color={c.leftover >= 0 ? colors.success : colors.danger}>{money(c.leftover, { sign: true })}</T>
                <T variant="caption" style={{ fontSize: 12 }}>{c.overspend > 0 ? `${money(c.overspend, { whole: true })} over budget` : 'On budget'}</T>
              </View>
            </Pressable>
          </View>
        ))}
      </Card>
    </>
  );
}
