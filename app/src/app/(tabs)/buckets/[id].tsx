import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { goBack, openDetail } from '@/lib/navigation';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Banner, Button, Card, Divider, EmptyState, ErrorView, IconButton, Loading, ProgressBar, Screen, SectionTitle, T, confirm, useResponsive, type IconName } from '@/components/ui';
import { Donut } from '@/components/charts';
import { MoveMoneySheet } from '@/components/MoveMoneySheet';
import { BucketFormSheet } from '@/components/BucketFormSheet';
import { BucketRebalanceSheet } from '@/components/BucketRebalanceSheet';
import { api } from '@/lib/api';
import { useApiMutation, useBucket, useBuckets, useBudgets } from '@/lib/queries';
import { accountColor, money, monthsUntil, relativeTime, shortDate } from '@/lib/format';
import type { BucketHistoryItem } from '@/lib/types';
import { colors, font, radius, space } from '@/theme';

export default function BucketDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const detail = useBucket(id);
  const all = useBuckets();
  const budgets = useBudgets();
  const { isWide } = useResponsive();
  const [move, setMove] = useState<{ from: string | null; to: string | null; title: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [rebalancing, setRebalancing] = useState(false);
  const del = useApiMutation(() => api(`/buckets/${id}`, { method: 'DELETE' }));

  if (detail.isLoading || all.isLoading) return <Screen title="Bucket" back><Loading /></Screen>;
  if (detail.error || all.error || !detail.data || !all.data) {
    return <Screen title="Bucket" back><ErrorView error={detail.error ?? all.error} onRetry={() => { detail.refetch(); all.refetch(); }} /></Screen>;
  }

  const { bucket: b, history } = detail.data;
  const data = all.data;
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  const progress = b.targetAmount ? b.balance / b.targetAmount : null;
  const months = b.targetDate ? monthsUntil(b.targetDate) : null;
  const remaining = b.targetAmount ? Math.max(b.targetAmount - b.balance, 0) : 0;
  const perMonth = remaining > 0 && months && months > 0 ? Math.ceil(remaining / months) : null;
  const others = data.buckets.filter((x) => x.id !== b.id);
  const plannedLeftover = Math.max(budgets.data?.plan.surplus ?? 0, 0);

  const remove = () =>
    confirm(`Delete “${b.name}”?`, `${money(b.balance)} will go back to Unassigned. Your real accounts are not affected.`, async () => {
      await del.mutateAsync();
      goBack();
    });

  const actions: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }[] = [
    { icon: 'add-circle-outline', label: 'Add money', onPress: () => setMove({ from: null, to: b.id, title: `Add to ${b.name}` }), disabled: data.totals.unassigned <= 0 },
    { icon: 'remove-circle-outline', label: 'Withdraw', onPress: () => setMove({ from: b.id, to: null, title: `Withdraw from ${b.name}` }), disabled: b.balance <= 0 },
    { icon: 'swap-horizontal-outline', label: 'Move', onPress: () => setMove({ from: b.id, to: others[0]?.id ?? null, title: 'Move to another bucket' }), disabled: b.balance <= 0 || !others.length },
    { icon: 'git-compare-outline', label: 'Change accounts', onPress: () => setRebalancing(true), disabled: b.balance <= 0 },
  ];

  return (
    <Screen
      title={b.name}
      back
      onRefresh={() => { detail.refetch(); all.refetch(); }}
      refreshing={detail.isRefetching}
      actions={
        <>
          <IconButton icon="create-outline" onPress={() => setEditing(true)} label="Edit" />
          <IconButton icon="trash-outline" color={colors.danger} onPress={remove} label="Delete" />
        </>
      }
    >
      {b.unbacked > 0 && (
        <Banner tone="danger" title={`${money(b.unbacked)} of this bucket isn't backed by real money`} message="An account it draws from has dropped below what buckets claim. Fix it from the Buckets tab." action={<Button title="Resolve" size="sm" variant="secondary" onPress={() => router.navigate('/buckets')} />} />
      )}

      <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg }}>
        <Card style={{ flex: isWide ? 1.3 : undefined, overflow: 'hidden' }} padded={false}>
          <View style={{ backgroundColor: `${b.color}14`, padding: space.xl }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: `${b.color}26`, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 30 }}>{b.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <T variant="overline">Balance</T>
                <T variant="display" style={font.numeric}>{money(b.balance)}</T>
              </View>
            </View>
            {progress !== null && (
              <View style={{ marginTop: space.xl, gap: 8 }}>
                <ProgressBar value={progress} color={b.color} height={10} track="rgba(255,255,255,0.8)" />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                  <T variant="caption">{Math.min(100, Math.round(progress * 100))}% of {money(b.targetAmount!, { whole: true })}</T>
                  {remaining > 0 ? <T variant="caption">{money(remaining)} to go</T> : <Badge label="Goal reached" tone="success" icon="checkmark" />}
                </View>
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.lg, flexWrap: 'wrap' }}>
              {b.targetDate && <Meta icon="calendar-outline" text={`Target ${shortDate(b.targetDate)}${months !== null && months >= 0 ? ` · ${months} mo left` : ''}`} />}
              {perMonth && <Meta icon="trending-up-outline" text={`Save ${money(perMonth)}/mo to get there`} />}
              {!b.targetAmount && <Meta icon="flag-outline" text="No target set" />}
              <Meta
                icon="pie-chart-outline"
                text={
                  b.leftoverShare
                    ? `Gets ${b.leftoverShare}% of each month's leftover${plannedLeftover > 0 ? ` (≈ ${money(Math.round((plannedLeftover * b.leftoverShare) / 100))}/mo)` : ''}`
                    : 'No share of the monthly leftover'
                }
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: space.md }}>
            {actions.map((a) => (
              <Pressable
                key={a.label}
                onPress={a.onPress}
                disabled={a.disabled}
                style={({ hovered }: any) => ({ width: '25%', minWidth: 80, alignItems: 'center', paddingVertical: space.md, borderRadius: radius.md, opacity: a.disabled ? 0.4 : 1, backgroundColor: hovered && !a.disabled ? colors.surfaceAlt : undefined })}
              >
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: `${b.color}1A`, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
                  <Ionicons name={a.icon} size={22} color={b.color} />
                </View>
                <T variant="caption" center style={{ fontSize: 12, fontWeight: font.semibold, color: colors.text }}>{a.label}</T>
              </Pressable>
            ))}
          </View>
        </Card>

        <Card style={{ flex: isWide ? 1 : undefined }}>
          <T variant="h3">Where this money lives</T>
          <T variant="caption" style={{ marginTop: 2, marginBottom: space.lg }}>A slice of each real account is set aside for {b.name}.</T>
          {b.allocations.length === 0 ? (
            <EmptyState icon="file-tray-outline" title="Nothing here yet" message="Add money from Unassigned to start filling this bucket." />
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xl, flexWrap: 'wrap' }}>
              <Donut size={140} thickness={16} segments={b.allocations.map((al) => ({ value: al.amount, color: byId.get(al.accountId) ? accountColor(byId.get(al.accountId)!) : colors.unassigned }))}>
                <T variant="caption">{b.allocations.length} account{b.allocations.length > 1 ? 's' : ''}</T>
              </Donut>
              <View style={{ flex: 1, minWidth: 180, gap: space.md }}>
                {b.allocations.map((al) => {
                  const a = byId.get(al.accountId);
                  return (
                    <Pressable key={al.accountId} onPress={() => openDetail(`/accounts/${al.accountId}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: a ? accountColor(a) : colors.unassigned }} />
                      <View style={{ flex: 1 }}>
                        <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{a?.name ?? 'Account'}</T>
                        <T variant="caption" style={{ fontSize: 12 }}>{Math.round((al.amount / Math.max(b.balance, 1)) * 100)}% of bucket{a ? ` · ${money(a.balance)} in account` : ''}</T>
                      </View>
                      <T variant="bodyStrong" style={[{ fontSize: 14 }, font.numeric]}>{money(al.amount)}</T>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </Card>
      </View>

      <SectionTitle title="History" />
      <Card padded={false}>
        {history.length === 0 ? (
          <EmptyState icon="time-outline" title="No activity yet" />
        ) : (
          history.map((h, i) => (
            <View key={h.id}>
              {i > 0 && <Divider style={{ marginLeft: 72 }} />}
              <HistoryRow item={h} />
            </View>
          ))
        )}
      </Card>

      {move && <MoveMoneySheet visible onClose={() => setMove(null)} data={data} from={move.from} to={move.to} title={move.title} />}
      <BucketFormSheet visible={editing} onClose={() => setEditing(false)} bucket={b} />
      <BucketRebalanceSheet visible={rebalancing} onClose={() => setRebalancing(false)} bucket={b} accounts={data.accounts} />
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

const KIND: Record<BucketHistoryItem['kind'], { icon: IconName; color: string }> = {
  deposit: { icon: 'arrow-down', color: colors.success },
  withdraw: { icon: 'arrow-up', color: colors.textMuted },
  move: { icon: 'swap-horizontal', color: colors.primary },
  rebalance: { icon: 'git-compare-outline', color: colors.accent },
  adjust: { icon: 'alert-circle-outline', color: colors.danger },
  close: { icon: 'calendar-outline', color: colors.success },
};

function HistoryRow({ item: h }: { item: BucketHistoryItem }) {
  const title =
    h.kind === 'deposit'
      ? 'Added from Unassigned'
      : h.kind === 'withdraw'
        ? 'Returned to Unassigned'
        : h.kind === 'move'
          ? h.total >= 0
            ? `Moved in from ${h.counterparty ?? 'another bucket'}`
            : `Moved to ${h.counterparty ?? 'another bucket'}`
          : h.kind === 'rebalance'
            ? 'Changed backing accounts'
            : h.kind === 'close'
              ? (h.note ?? 'Month closed')
              : 'Reduced to cover a shortfall';
  const meta = KIND[h.kind];
  const legs = h.legs.map((l) => `${l.accountName} ${money(l.amount, { sign: h.kind === 'rebalance' })}`).join(' · ');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: `${meta.color}1A`, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={meta.icon} size={18} color={meta.color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>{h.note && h.kind !== 'adjust' && h.kind !== 'close' ? `${title} · ${h.note}` : title}</T>
        <T variant="caption" numberOfLines={2} style={{ marginTop: 2 }}>
          {legs}
          {'\n'}
          {h.userName ? `${h.userName.split(' ')[0]} · ` : ''}
          {relativeTime(h.createdAt)}
        </T>
      </View>
      {h.kind !== 'rebalance' && (
        <T variant="bodyStrong" color={h.total > 0 ? colors.success : colors.text} style={font.numeric}>
          {money(h.total, { sign: true })}
        </T>
      )}
    </View>
  );
}
