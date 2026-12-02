import { useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CashflowBars, Donut, Legend } from '@/components/charts';
import { Button, Card, EmptyState, ErrorView, IconBubble, Loading, Money, ProgressBar, Screen, Segmented, T, useResponsive, type IconName } from '@/components/ui';
import { categoryMeta, money, monthLabel } from '@/lib/format';
import { useCashflow } from '@/lib/queries';
import { colors, radius, space } from '@/theme';

function Kpi({ label, icon, color, children, hint }: {
  label: string;
  icon: IconName;
  color: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: 200 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <IconBubble icon={icon} color={color} size={30} />
        <T variant="label">{label}</T>
      </View>
      {children}
      {hint ? <T variant="caption" style={{ marginTop: 4, fontSize: 12 }}>{hint}</T> : null}
    </Card>
  );
}

/** Open Activity showing exactly the transactions behind a Cashflow number. */
function openActivity(category: string, month: string, direction: 'in' | 'out') {
  // `t` changes on every tap so Activity re-applies the filter even if the other params are unchanged.
  router.navigate({ pathname: '/activity', params: { category, month, direction, t: String(Date.now()) } });
}

export default function CashflowScreen() {
  const { isWide } = useResponsive();
  const [range, setRange] = useState('6');
  const [month, setMonth] = useState<string | undefined>(undefined);
  const q = useCashflow(Number(range), month);
  // Keep showing the previous numbers while a newly selected month loads.
  const last = useRef(q.data);
  if (q.data) last.current = q.data;
  const shown = q.data ?? last.current;

  const header = (
    <View style={{ width: 200 }}>
      <Segmented
        value={range}
        onChange={(v) => {
          setRange(v);
          setMonth(undefined);
        }}
        options={[{ value: '3', label: '3M' }, { value: '6', label: '6M' }, { value: '12', label: '12M' }]}
      />
    </View>
  );

  if (!shown && q.isLoading) {
    return <Screen title="Cashflow" actions={isWide ? header : undefined}><Loading /></Screen>;
  }
  if (!shown) {
    return <Screen title="Cashflow"><ErrorView error={q.error} onRetry={() => q.refetch()} /></Screen>;
  }

  const data = shown;
  const hasAny = data.months.some((m) => m.count > 0);
  const sel = data.months.find((m) => m.month === data.selectedMonth) ?? { month: data.selectedMonth, income: 0, expenses: 0, net: 0, count: 0 };
  const spendTotal = data.categories.reduce((s, c) => s + c.amount, 0);
  const incomeTotal = data.incomeSources.reduce((s, c) => s + c.amount, 0);
  const rate = data.savingsRate;

  return (
    <Screen
      title="Cashflow"
      subtitle="Money in vs. money out, month by month"
      actions={isWide ? header : undefined}
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching}
    >
      {!isWide && <View style={{ marginBottom: space.lg }}>{header}</View>}
      {!hasAny ? (
        <Card>
          <EmptyState
            icon="bar-chart-outline"
            title="No transactions in this period"
            message="Import a CSV from your bank to see where your money comes from and where it goes."
            action={<Button title="Import transactions" icon="cloud-upload-outline" onPress={() => router.push('/import')} />}
          />
        </Card>
      ) : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, marginBottom: space.lg }}>
            <Kpi label="Avg. monthly income" icon="arrow-down-circle-outline" color={colors.success}>
              <Money cents={data.averages.income} variant="h2" whole />
            </Kpi>
            <Kpi label="Avg. monthly spending" icon="arrow-up-circle-outline" color={colors.danger}>
              <Money cents={data.averages.expenses} variant="h2" whole />
            </Kpi>
            <Kpi label="Avg. monthly net" icon="trending-up-outline" color={colors.primary}>
              <Money cents={data.averages.net} variant="h2" whole sign color={data.averages.net >= 0 ? colors.success : colors.danger} />
            </Kpi>
            <Kpi label="Savings rate" icon="leaf-outline" color={colors.accent} hint="Share of income you kept">
              <T variant="h2" color={rate === null ? colors.textMuted : rate >= 0 ? colors.text : colors.danger}>
                {rate === null ? '—' : `${Math.round(rate * 100)}%`}
              </T>
            </Kpi>
          </View>

          <Card style={{ marginBottom: space.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.lg, flexWrap: 'wrap', gap: space.sm }}>
              <T variant="h3">Income vs. spending</T>
              <Legend items={[{ label: 'Income', color: colors.success }, { label: 'Spending', color: '#FB7185' }]} />
            </View>
            <CashflowBars months={data.months} selected={data.selectedMonth} onSelect={setMonth} height={isWide ? 220 : 160} />
            <T variant="caption" style={{ marginTop: space.sm, fontSize: 12 }}>
              Tap a month for details. Transfers between your own accounts (like paying your credit card) are excluded.
            </T>
          </Card>

          <T variant="h2" style={{ marginBottom: space.md, marginTop: space.sm }}>{monthLabel(data.selectedMonth, true)}</T>
          <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.lg, flexWrap: 'wrap' }}>
            <MonthStat label="Income" cents={sel.income} color={colors.success} />
            <MonthStat label="Spending" cents={sel.expenses} color={colors.danger} />
            <MonthStat label="Net" cents={sel.net} color={sel.net >= 0 ? colors.success : colors.danger} sign />
          </View>

          <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg, alignItems: 'flex-start' }}>
            <Card style={{ flex: isWide ? 3 : undefined, alignSelf: 'stretch' }}>
              <T variant="h3" style={{ marginBottom: space.md }}>Spending by category</T>
              {data.categories.length === 0 ? (
                <T variant="caption">No spending recorded this month.</T>
              ) : (
                <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.xl, alignItems: isWide ? 'flex-start' : 'stretch' }}>
                  {isWide && (
                    <Donut size={170} thickness={20} segments={data.categories.map((c) => ({ value: c.amount, color: categoryMeta(c.category).color }))}>
                      <T variant="caption" style={{ fontSize: 12 }}>Spent</T>
                      <T variant="h3">{money(spendTotal, { whole: true })}</T>
                    </Donut>
                  )}
                  <View style={{ flex: 1, alignSelf: 'stretch' }}>
                    {data.categories.map((c) => {
                      const meta = categoryMeta(c.category);
                      const pct = spendTotal ? c.amount / spendTotal : 0;
                      return (
                        <Pressable
                          key={c.category}
                          onPress={() => openActivity(c.category, data.selectedMonth, 'out')}
                          style={({ hovered }: any) => [{ paddingVertical: 10, paddingHorizontal: 6, borderRadius: radius.md }, hovered && { backgroundColor: colors.surfaceAlt }]}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: 8 }}>
                            <IconBubble icon={meta.icon as IconName} color={meta.color} size={32} />
                            <View style={{ flex: 1 }}>
                              <T variant="bodyStrong" style={{ fontSize: 14 }}>{c.category}</T>
                              <T variant="caption" style={{ fontSize: 12 }}>{c.count} transaction{c.count === 1 ? '' : 's'}</T>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Money cents={c.amount} variant="bodyStrong" style={{ fontSize: 14 }} />
                              <T variant="caption" style={{ fontSize: 12 }}>{Math.round(pct * 100)}%</T>
                            </View>
                          </View>
                          <ProgressBar value={pct} color={meta.color} height={6} />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </Card>

            <Card style={{ flex: isWide ? 2 : undefined, alignSelf: 'stretch' }}>
              <T variant="h3" style={{ marginBottom: space.md }}>Income sources</T>
              {data.incomeSources.length === 0 ? (
                <T variant="caption">No income recorded this month.</T>
              ) : (
                data.incomeSources.map((c) => {
                  const meta = categoryMeta(c.category);
                  return (
                    <Pressable
                      key={c.category}
                      onPress={() => openActivity(c.category, data.selectedMonth, 'in')}
                      style={({ hovered }: any) => [{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: 6, borderRadius: radius.md }, hovered && { backgroundColor: colors.surfaceAlt }]}
                    >
                      <IconBubble icon={meta.icon as IconName} color={meta.color} size={32} />
                      <View style={{ flex: 1 }}>
                        <T variant="bodyStrong" style={{ fontSize: 14 }}>{c.category}</T>
                        <T variant="caption" style={{ fontSize: 12 }}>
                          {c.count} deposit{c.count === 1 ? '' : 's'} · {incomeTotal ? Math.round((c.amount / incomeTotal) * 100) : 0}%
                        </T>
                      </View>
                      <Money cents={c.amount} variant="bodyStrong" color={colors.success} style={{ fontSize: 14 }} />
                    </Pressable>
                  );
                })
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }}>
                <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
                <T variant="caption" style={{ flex: 1, fontSize: 12 }}>Recategorize transactions in Activity to fine-tune these numbers.</T>
              </View>
            </Card>
          </View>
        </>
      )}
    </Screen>
  );
}

function MonthStat({ label, cents, color, sign }: { label: string; cents: number; color: string; sign?: boolean }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 140, backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
        <T variant="label">{label}</T>
      </View>
      <Money cents={cents} variant="h2" sign={sign} style={{ marginTop: 6 }} color={sign ? color : undefined} />
    </View>
  );
}
