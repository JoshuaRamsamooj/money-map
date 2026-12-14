import { useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Banner, Button, Divider, Loading, Money, MoneyInput, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation, useMonthPreview } from '@/lib/queries';
import { centsToInput, money, parseMoney, todayIso } from '@/lib/format';
import type { MonthPreview } from '@/lib/types';
import { overspendNote } from './BudgetBits';
import { colors, font, radius, space } from '@/theme';

const UNASSIGNED = 'unassigned';

/**
 * Close a month: split what would have been left on budget into buckets (by the leftover plan, or
 * amounts edited for this month), then choose which buckets (or Unassigned) give up the
 * overspending, instead of every bucket getting a little less. The two together add up to the
 * month's actual leftover.
 */
export function CloseMonthSheet({
  visible,
  onClose,
  month,
  onEditShares,
}: {
  visible: boolean;
  onClose: () => void;
  month: string | null;
  onEditShares: () => void;
}) {
  const q = useMonthPreview(visible ? month : null);
  const p = q.data;
  const [cover, setCover] = useState<Record<string, string>>({});
  /** Split amounts edited for this month; null follows the leftover plan. */
  const [split, setSplit] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setCover({});
      setSplit(null);
      setError(null);
    }
  }, [visible, month]);

  const close = useApiMutation((body: { cover: { bucketId: string | null; amount: number }[]; split?: { bucketId: string; amount: number }[] }) =>
    api(`/budgets/months/${month}/close`, { body: { ...body, today: todayIso() } }),
  );

  const planned = (id: string) => p?.split.find((s) => s.bucketId === id)?.amount ?? 0;
  const amountOf = (key: string) => parseMoney(cover[key] ?? '') ?? 0;
  const splitOf = (id: string) => (split ? (parseMoney(split[id] ?? '') ?? 0) : planned(id));
  const splitTotal = p ? p.buckets.reduce((t, b) => t + splitOf(b.id), 0) : 0;
  const keptUnassigned = (p?.toSplit ?? 0) - splitTotal;
  const chosen = p ? [UNASSIGNED, ...p.buckets.map((b) => b.id)].reduce((t, k) => t + amountOf(k), 0) : 0;
  const remaining = (p?.toCover ?? 0) - chosen;
  const bad = (v: string) => v.trim() !== '' && (parseMoney(v) === null || parseMoney(v)! < 0);
  const invalidInput = Object.values(cover).some(bad) || (split !== null && Object.values(split).some(bad));

  const editSplit = () => p && setSplit(Object.fromEntries(p.buckets.map((b) => [b.id, planned(b.id) ? centsToInput(planned(b.id)) : ''])));

  const submit = () => {
    if (!p) return;
    setError(null);
    if (invalidInput) return setError('Amounts must be zero or more');
    if (keptUnassigned < 0) return setError(`The split is ${money(-keptUnassigned)} more than the ${money(p.toSplit)} there is to split`);
    if (remaining !== 0) return setError(`Choose where all ${money(p.toCover)} comes from (${money(Math.abs(remaining))} ${remaining > 0 ? 'left to choose' : 'too much'})`);
    const body = {
      cover: [
        ...(amountOf(UNASSIGNED) ? [{ bucketId: null, amount: amountOf(UNASSIGNED) }] : []),
        ...p.buckets.filter((b) => amountOf(b.id) > 0).map((b) => ({ bucketId: b.id, amount: amountOf(b.id) })),
      ],
      ...(split ? { split: p.buckets.filter((b) => splitOf(b.id) > 0).map((b) => ({ bucketId: b.id, amount: splitOf(b.id) })) } : {}),
    };
    close.mutate(body, { onSuccess: onClose, onError: (e) => setError(e.message) });
  };

  const sharedPercent = p ? p.split.reduce((t, s) => t + s.percent, 0) : 0;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={p ? `Close ${p.label.split(' ')[0]}` : 'Close month'}
      subtitle="Put what's left after this month's spending into your buckets."
      width={620}
      footer={
        <Button
          title={p ? `Close ${p.label.split(' ')[0]}` : 'Close month'}
          onPress={submit}
          loading={close.isPending}
          disabled={!p || !p.ended || !!p.closed}
          size="lg"
          full
        />
      }
    >
      {error && <Banner tone="danger" title={error} />}
      {q.isLoading || !p ? (
        <Loading />
      ) : (
        <>
          <MonthResult p={p} />

          {/* The split */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xl }}>
            <T variant="h3" style={{ flex: 1 }}>
              {p.toCover > 0 && p.toSplit > 0 ? '1. ' : ''}
              {split ? `Split ${money(p.toSplit)}` : `Split ${money(p.toSplit)} by your leftover plan`}
            </T>
            {p.toSplit > 0 && p.buckets.length > 0 && (
              split ? (
                <Button title="Use plan" size="sm" variant="ghost" icon="refresh-outline" onPress={() => setSplit(null)} />
              ) : (
                <Button title="Edit amounts" size="sm" variant="ghost" icon="create-outline" onPress={editSplit} />
              )
            )}
          </View>
          <T variant="caption" style={{ marginTop: 2, marginBottom: space.md }}>
            {p.overspend > 0 && p.toSplit > 0
              ? `What you'd have kept if spending had stayed on budget. The ${money(p.overspend)} over budget comes back out in step 2.`
              : p.toSplit > 0
                ? split
                  ? "Choose how much each bucket gets this month. Your leftover plan doesn't change."
                  : 'Left over this month.'
                : 'Nothing left over to split this month.'}
          </T>
          {p.toSplit <= 0 ? null : split ? (
            <View style={{ gap: space.sm }}>
              {p.buckets.map((b) => {
                const share = p.split.find((s) => s.bucketId === b.id)?.percent;
                return (
                  <Row
                    key={b.id}
                    icon={b.icon}
                    color={b.color}
                    name={b.name}
                    detail={share ? `${share}% in your plan` : 'No share in your plan'}
                    right={<MoneyInput value={split[b.id] ?? ''} onChangeText={(v) => setSplit((c) => ({ ...c, [b.id]: v }))} style={{ width: 130, marginBottom: 0 }} />}
                  />
                );
              })}
              <Row
                icon="🗂️"
                color={colors.unassigned}
                name="Stays Unassigned"
                detail={keptUnassigned < 0 ? `${money(-keptUnassigned)} more than there is to split` : 'Whatever you don\'t split'}
                right={<Money cents={keptUnassigned} color={keptUnassigned < 0 ? colors.danger : colors.text} />}
              />
              <Button title="Change plan percentages" size="sm" variant="ghost" icon="pie-chart-outline" onPress={onEditShares} style={{ alignSelf: 'flex-start' }} />
            </View>
          ) : p.split.length === 0 ? (
            <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space.md, gap: space.sm }}>
              <T variant="caption">You haven't chosen how leftover money is split, so it would all stay Unassigned. Set a plan, or edit the amounts for just this month.</T>
              <Button title="Set leftover plan" size="sm" variant="secondary" onPress={onEditShares} style={{ alignSelf: 'flex-start' }} />
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              {p.split.map((s) => (
                <Row key={s.bucketId} icon={s.icon} color={s.color} name={s.name} detail={`${s.percent}%`} right={<Money cents={s.amount} sign color={colors.success} />} />
              ))}
              <Row icon="🗂️" color={colors.unassigned} name="Stays Unassigned" detail={`${100 - sharedPercent}%`} right={<Money cents={p.keptUnassigned} />} />
            </View>
          )}

          {/* Where the overspending comes from */}
          {p.toCover > 0 && (
            <>
              <T variant="h3" style={{ marginTop: space.xl }}>
                {p.toSplit > 0 ? '2. ' : ''}
                {p.overspend > 0 ? `Which buckets give up the ${money(p.toCover)}?` : `Where does the ${money(p.toCover)} come from?`}
              </T>
              <T variant="caption" style={{ marginTop: 2, marginBottom: space.md }}>
                {p.overspend > 0
                  ? `${p.toSplit > 0 ? 'The split above assumes you stayed on budget, but y' : 'Y'}ou spent ${money(p.overspend)} more than your budgets planned`
                  : 'You spent more than came in'}
                {p.overspend > 0 && p.toCover > p.overspend ? `, and ${money(p.toCover - p.overspend)} more than came in` : ''}. Take it from the buckets that should pay for it, or from Unassigned money.
              </T>
              {[
                { id: UNASSIGNED, name: 'Unassigned', icon: '🗂️', color: colors.unassigned, available: p.unassigned - splitTotal },
                ...p.buckets.map((b) => ({ ...b, available: b.balance + splitOf(b.id) })),
              ].map((b) => {
                const over = amountOf(b.id) > b.available;
                return (
                  <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm }}>
                    <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: `${b.color}1F`, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 18 }}>{b.icon}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{b.name}</T>
                      <T variant="caption" style={{ fontSize: 12 }} color={over ? colors.danger : undefined}>
                        {over ? `Only ${money(b.available)} available` : `${money(b.available)} available`}
                      </T>
                    </View>
                    {remaining > 0 && (
                      <Button
                        title="Rest"
                        size="sm"
                        variant="ghost"
                        onPress={() => setCover((c) => ({ ...c, [b.id]: centsToInput(amountOf(b.id) + remaining) }))}
                      />
                    )}
                    <MoneyInput value={cover[b.id] ?? ''} onChangeText={(v) => setCover((c) => ({ ...c, [b.id]: v }))} style={{ width: 130, marginBottom: 0 }} />
                  </View>
                );
              })}
              <T variant="caption" color={remaining === 0 ? colors.success : colors.warning} style={{ marginTop: space.xs }}>
                {remaining === 0 ? 'All accounted for.' : remaining > 0 ? `${money(remaining)} left to choose` : `${money(-remaining)} more than needed`}
              </T>
            </>
          )}

          {/* What will happen */}
          <NetChanges p={p} splitOf={splitOf} amountOf={amountOf} keptUnassigned={keptUnassigned} />
        </>
      )}
    </Sheet>
  );
}

/** Planned vs actual for the month, including spending no budget covers. */
export function MonthResult({ p }: { p: MonthPreview }) {
  return (
    <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.lg, padding: space.lg, gap: space.sm }}>
      <Line label="Income received" value={p.income.received} hint={p.income.expected ? `Expected ${money(p.income.expected)}` : 'No income budget set'} />
      <Line
        label="Spending"
        value={-p.spending.actual}
        hint={[
          p.spending.planned !== null ? `Budgeted ${money(p.spending.planned)}` : 'No spending budgets',
          p.spending.unbudgetedTotal ? `includes ${money(p.spending.unbudgetedTotal)} unbudgeted` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      />
      <Divider />
      <Line label={p.leftover >= 0 ? 'Left over' : 'Spent more than came in'} value={p.leftover} hint={overspendNote(p) ?? undefined} strong />
    </View>
  );
}

/** Each bucket's net change, plus what stays Unassigned; together they add up to the leftover. */
function NetChanges({
  p,
  splitOf,
  amountOf,
  keptUnassigned,
}: {
  p: MonthPreview;
  splitOf: (id: string) => number;
  amountOf: (key: string) => number;
  keptUnassigned: number;
}) {
  const rows = p.buckets.map((b) => ({ ...b, net: splitOf(b.id) - amountOf(b.id) })).filter((b) => b.net !== 0);
  const unassigned = keptUnassigned - amountOf(UNASSIGNED);
  const total = rows.reduce((t, b) => t + b.net, 0) + unassigned;
  if (!rows.length && !unassigned) return null;
  return (
    <>
      <T variant="h3" style={{ marginTop: space.xl, marginBottom: space.sm }}>What closing will do</T>
      <View style={{ gap: space.sm }}>
        {rows.map((b) => (
          <Row key={b.id} icon={b.icon} color={b.color} name={b.name} detail={`${money(b.balance)} now → ${money(b.balance + b.net)}`} right={<Money cents={b.net} sign color={b.net > 0 ? colors.success : colors.text} />} />
        ))}
        {unassigned !== 0 && (
          <Row icon="🗂️" color={colors.unassigned} name="Unassigned" detail={unassigned > 0 ? 'Keeps this part of the leftover' : 'Pays this part of the overspending'} right={<Money cents={unassigned} sign />} />
        )}
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <T variant="bodyStrong" style={{ flex: 1, fontSize: 14 }}>{p.leftover >= 0 ? 'Adds up to what was left over' : 'Adds up to what you spent beyond income'}</T>
          <Money cents={total} variant="bodyStrong" color={total === p.leftover ? (total >= 0 ? colors.success : colors.danger) : colors.warning} style={{ fontSize: 14 }} />
        </View>
      </View>
    </>
  );
}

function Row({ icon, color, name, detail, right }: { icon: string; color: string; name: string; detail?: string; right: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: `${color}1F`, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 18 }}>{icon}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{name}</T>
        {detail ? <T variant="caption" style={[{ fontSize: 12 }, font.numeric]}>{detail}</T> : null}
      </View>
      {right}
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
      <Money cents={value} sign={!strong} variant={strong ? 'bodyStrong' : 'body'} color={strong ? (value >= 0 ? colors.success : colors.danger) : colors.text} style={{ fontSize: 14 }} />
    </View>
  );
}
