import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { goBack } from '@/lib/navigation';
import { Banner, Card, Divider, EmptyState, ErrorView, IconBubble, IconButton, Loading, Money, ProgressBar, Screen, SectionTitle, T, confirm, useResponsive, type IconName } from '@/components/ui';
import { BudgetBar, BudgetHistoryBars, STATUS, StatusBadge } from '@/components/BudgetBits';
import { BudgetFormSheet } from '@/components/BudgetFormSheet';
import { TransactionRow } from '@/components/TransactionRow';
import { TransactionSheet } from '@/components/TransactionSheet';
import { api } from '@/lib/api';
import { useApiMutation, useBudget } from '@/lib/queries';
import { categoryMeta, dateRange, money, periodMeta, shortDate, todayIso } from '@/lib/format';
import type { Transaction } from '@/lib/types';
import { colors, font, space } from '@/theme';

export default function BudgetDetail() {
  // ?at=YYYY-MM-DD (from the month review) opens the period containing that date.
  const { id, at } = useLocalSearchParams<{ id: string; at?: string }>();
  const [offset, setOffset] = useState<number | null>(at ? null : 0);
  useEffect(() => setOffset(at ? null : 0), [id, at]);
  const q = useBudget(id, offset, at);
  useEffect(() => {
    if (offset === null && q.data) setOffset(q.data.offset);
  }, [offset, q.data]);
  const { isWide } = useResponsive();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Transaction | undefined>();
  const del = useApiMutation(() => api(`/budgets/${id}`, { method: 'DELETE' }));

  if (q.isLoading && !q.data) return <Screen title="Budget" back><Loading /></Screen>;
  if (q.error || !q.data) return <Screen title="Budget" back><ErrorView error={q.error} onRetry={q.refetch} /></Screen>;

  const { budget: b, period: p, categories, transactions, history, terms } = q.data;
  const shown = offset ?? q.data.offset;
  // The amount that applied in the viewed period; budgets can change over time.
  const amount = terms.amount;
  const meta = periodMeta(b.period);
  const current = shown === 0;
  const income = b.kind === 'income';
  const remove = () =>
    confirm(`Delete “${b.name}”?`, 'Your transactions are not affected.', async () => {
      await del.mutateAsync();
      goBack();
    });

  return (
    <Screen
      title={b.name}
      subtitle={
        income
          ? `Expected income · ${money(b.amount)} per ${meta.noun} · Everything categorized as Income`
          : `${meta.label} · ${money(b.amount)} per ${meta.noun} · ${b.categories.length ? b.categories.join(', ') : 'All spending'}`
      }
      back
      onRefresh={q.refetch}
      refreshing={q.isRefetching}
      actions={
        <>
          <IconButton icon="create-outline" onPress={() => setEditing(true)} label="Edit" />
          <IconButton icon="trash-outline" color={colors.danger} onPress={remove} label="Delete" />
        </>
      }
    >
      {/* Period picker */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.lg }}>
        <IconButton icon="chevron-back" onPress={() => setOffset((o) => (o ?? shown) - 1)} label={`Previous ${meta.noun}`} bg={colors.surface} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <T variant="bodyStrong">{dateRange(p.start, p.end)}</T>
          <T variant="caption">{current ? `This ${meta.noun}` : shown === -1 ? `Last ${meta.noun}` : `${-shown} ${meta.noun === '2 weeks' ? 'periods' : `${meta.noun}s`} ago`}</T>
        </View>
        <IconButton icon="chevron-forward" onPress={() => setOffset((o) => Math.min((o ?? shown) + 1, 0))} label={`Next ${meta.noun}`} bg={colors.surface} color={current ? colors.border : colors.text} />
      </View>

      {(amount !== b.amount || terms.categories.join() !== b.categories.join()) && (
        <Banner
          tone="primary"
          icon="time-outline"
          title={`In this ${meta.noun} the budget was ${money(amount)}${terms.categories.join() !== b.categories.join() ? ` for ${terms.categories.length ? terms.categories.join(', ') : 'all spending'}` : ''}`}
          message={`It's ${money(b.amount)} now. Each period is measured against the budget it had at the time.`}
        />
      )}
      <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg }}>
        <Card style={{ flex: isWide ? 1.3 : undefined, overflow: 'hidden' }} padded={false}>
          <View style={{ backgroundColor: `${b.color}14`, padding: space.xl }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: `${b.color}26`, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 30 }}>{b.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <T variant="overline">{income ? (current ? 'Received so far' : 'Received') : current ? 'Spent so far' : 'Spent'}</T>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                  <T variant="display" style={font.numeric}>{money(income ? p.received : Math.max(p.net, 0))}</T>
                  <T variant="caption">of {money(amount)}{income ? ' expected' : ''}</T>
                </View>
              </View>
              <StatusBadge status={p.status} kind={b.kind} />
            </View>
            <View style={{ marginTop: space.xl, gap: 8 }}>
              <BudgetBar p={p} color={b.color} height={12} kind={b.kind} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                {income ? (
                  <T variant="caption" color={p.status === 'short' ? STATUS.short.color : undefined}>
                    {p.remaining > 0 ? `${money(p.remaining)} ${p.status === 'short' ? 'less than expected' : 'still to come'}` : p.remaining < 0 ? `${money(-p.remaining)} more than expected` : 'All received'}
                  </T>
                ) : (
                  <T variant="caption" color={p.remaining < 0 ? STATUS.over.color : undefined}>
                    {p.remaining >= 0 ? `${money(p.remaining)} left` : `${money(-p.remaining)} over budget`}
                  </T>
                )}
                {current && <T variant="caption">{p.daysLeft} of {p.daysTotal} days left</T>}
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.lg, flexWrap: 'wrap' }}>
              {!income && current && p.dailyAllowance > 0 && <Meta icon="today-outline" text={`${money(p.dailyAllowance)}/day keeps you on budget`} />}
              {!income && current && p.projected !== null && p.daysLeft > 0 && (
                <Meta icon="trending-up-outline" text={`On pace for ${money(p.projected)} this ${meta.noun}`} />
              )}
            </View>
          </View>

          {/* How the net is made up */}
          {income ? (
            <View style={{ padding: space.lg, gap: space.sm }}>
              <Line label="Expected" value={amount} />
              <Line label={`Received (${p.count} payment${p.count === 1 ? '' : 's'})`} value={p.received} hint="Transfers between your own accounts don't count as income" />
              <Divider />
              <Line label={p.remaining >= 0 ? (p.status === 'short' ? 'Short by' : 'Still to come') : 'More than expected'} value={Math.abs(p.remaining)} strong />
            </View>
          ) : (
          <View style={{ padding: space.lg, gap: space.sm }}>
            <Line label="Purchases" value={p.spent} />
            <Line
              label="Refunds matched to these purchases"
              value={-p.refunded}
              hint="Credited here even if the money came back later"
            />
            <Line label="Other money back" value={-p.credits} hint="Refunds not matched to a purchase yet, counted when they arrived" />
            <Divider />
            <Line label="Net spending" value={p.net} strong />
          </View>
          )}
        </Card>

        <Card style={{ flex: isWide ? 1 : undefined }}>
          <T variant="h3">Recent {meta.noun === '2 weeks' ? 'periods' : `${meta.noun}s`}</T>
          <T variant="caption" style={{ marginTop: 2, marginBottom: space.lg }}>
            {income ? 'Income received each' : 'Net spending after refunds each'} {meta.noun === '2 weeks' ? 'period' : meta.noun}. Tap a bar to see it.
          </T>
          <BudgetHistoryBars
            items={history}
            amount={amount}
            color={b.color}
            kind={b.kind}
            today={todayIso()}
            selected={p.start}
            onSelect={(start) => {
              const i = history.findIndex((h) => h.start === start);
              if (i >= 0) setOffset((o) => (o ?? shown) + i - (history.length - 1));
            }}
          />
        </Card>
      </View>

      {categories.length > 1 && (
        <>
          <SectionTitle title="By category" />
          <Card>
            <View style={{ gap: space.md }}>
              {categories.map((c) => {
                const m = categoryMeta(c.category);
                return (
                  <View key={c.category} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                    <IconBubble icon={m.icon as IconName} color={m.color} size={36} />
                    <View style={{ flex: 1, gap: 6 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <T variant="bodyStrong" style={{ fontSize: 14 }}>{c.category}</T>
                        <T variant="bodyStrong" style={[{ fontSize: 14 }, font.numeric]}>{money(c.net)}</T>
                      </View>
                      <ProgressBar value={p.net > 0 ? c.net / p.net : 0} color={m.color} height={6} />
                      {c.refunded > 0 && <T variant="caption" style={{ fontSize: 12 }}>{money(c.spent)} spent − {money(c.refunded)} back</T>}
                    </View>
                  </View>
                );
              })}
            </View>
          </Card>
        </>
      )}

      <SectionTitle title={`Transactions (${transactions.length}${q.data.hasMoreTransactions ? '+' : ''})`} />
      <Card style={{ paddingVertical: space.xs }}>
        {transactions.length === 0 ? (
          <EmptyState icon="receipt-outline" title={income ? `No income yet this ${meta.noun}` : `No spending this ${meta.noun}`} message={!income && b.categories.length ? `Nothing in ${b.categories.join(', ')} between ${dateRange(p.start, p.end)}.` : undefined} />
        ) : (
          transactions.map((t, i) => (
            <View key={t.id}>
              {i > 0 && <Divider style={{ marginLeft: 52 }} />}
              <TransactionRow txn={t} onPress={() => setSelected(t)} />
              {t.refundOf && (t.date < p.start || t.date > p.end) && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 52, marginTop: -6, marginBottom: space.sm }}>
                  <Ionicons name="return-down-back-outline" size={12} color={colors.textMuted} />
                  <T variant="caption" style={{ fontSize: 12 }}>{`Arrived ${shortDate(t.date)}, credited to the ${meta.noun} of the purchase`}</T>
                </View>
              )}
            </View>
          ))
        )}
      </Card>

      <BudgetFormSheet visible={editing} onClose={() => setEditing(false)} budget={b} />
      <TransactionSheet visible={!!selected} onClose={() => setSelected(undefined)} txn={selected} />
    </Screen>
  );
}

function Meta({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Ionicons name={icon} size={15} color={colors.textMuted} />
      <T variant="caption">{text}</T>
    </View>
  );
}

function Line({ label, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
      <View style={{ flex: 1 }}>
        <T variant={strong ? 'bodyStrong' : 'body'} style={{ fontSize: 14 }}>{label}</T>
        {hint ? <T variant="caption" style={{ fontSize: 12 }}>{hint}</T> : null}
      </View>
      <Money cents={value} variant={strong ? 'bodyStrong' : 'body'} color={value < 0 ? colors.success : colors.text} style={{ fontSize: 14 }} />
    </View>
  );
}
