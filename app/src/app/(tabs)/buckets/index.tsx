import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { openDetail } from '@/lib/navigation';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorView,
  Grid,
  Loading,
  ProgressBar,
  Screen,
  SectionTitle,
  StackedBar,
  T,
  useResponsive,
} from '@/components/ui';
import { MoveMoneySheet } from '@/components/MoveMoneySheet';
import { BucketFormSheet } from '@/components/BucketFormSheet';
import { ShortfallSheet } from '@/components/ShortfallSheet';
import { LeftoverSharesSheet } from '@/components/LeftoverSharesSheet';
import { useBuckets } from '@/lib/queries';
import { accountColor, money, monthsUntil, shortDate } from '@/lib/format';
import type { Account, Bucket, BucketsResponse } from '@/lib/types';
import { colors, font, gradients, radius, space } from '@/theme';

export default function BucketsScreen() {
  const q = useBuckets();
  const { isWide } = useResponsive();
  const [move, setMove] = useState<{ from: string | null; to?: string | null } | null>(null);
  const [creating, setCreating] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  if (q.isLoading) return <Screen title="Buckets"><Loading /></Screen>;
  if (q.error || !q.data) return <Screen title="Buckets"><ErrorView error={q.error} onRetry={q.refetch} /></Screen>;
  const data = q.data;
  const fundable = data.accounts.filter((a) => a.fundable);
  const short = data.accounts.filter((a) => a.shortfall > 0);

  return (
    <Screen
      title="Buckets"
      subtitle="Set money aside for goals without opening new bank accounts"
      onRefresh={q.refetch}
      refreshing={q.isRefetching}
      actions={
        <>
          {data.buckets.length > 0 && <Button title={isWide ? 'Leftover plan' : 'Plan'} icon="pie-chart-outline" variant="secondary" onPress={() => setSharing(true)} />}
          {isWide && data.buckets.length > 0 && <Button title="Move money" icon="swap-horizontal" variant="secondary" onPress={() => setMove({ from: null })} />}
          <Button title={isWide ? 'New bucket' : 'New'} icon="add" onPress={() => setCreating(true)} />
        </>
      }
    >
      {short.map((a) => (
        <Banner
          key={a.id}
          tone="danger"
          title={`${a.name} is short ${money(a.shortfall)}`}
          message={`Buckets count on ${money(a.allocated)} here, but the account only holds ${money(Math.max(a.balance, 0))}. Probably spending since you last assigned money.`}
          action={<Button title="Fix" size="sm" variant="secondary" onPress={() => setFixing(a.id)} />}
        />
      ))}

      {fundable.length === 0 ? (
        <Card>
          <EmptyState
            icon="wallet-outline"
            title="Add a savings or chequing account first"
            message="Buckets are backed by real money in your chequing, savings, cash or investment accounts."
            action={<Button title="Go to accounts" onPress={() => router.push('/accounts')} />}
          />
        </Card>
      ) : (
        <>
          <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg }}>
            <View style={{ flex: isWide ? 1.4 : undefined }}>
              <SummaryCard data={data} />
            </View>
            <View style={{ flex: isWide ? 1 : undefined }}>
              <UnassignedCard data={data} onAssign={() => (data.buckets.length ? setMove({ from: null }) : setCreating(true))} />
            </View>
          </View>

          <SectionTitle title={`Your buckets${data.buckets.length ? ` (${data.buckets.length})` : ''}`} />
          {data.buckets.length === 0 ? (
            <Card>
              <EmptyState
                icon="albums-outline"
                title="Create your first bucket"
                message="Try “Emergency fund”, “New car” or “Vacation”. One bucket can draw from several accounts, and several buckets can share one account."
                action={<Button title="New bucket" icon="add" onPress={() => setCreating(true)} />}
              />
            </Card>
          ) : (
            <Grid min={300}>
              {data.buckets.map((b) => (
                <BucketCard key={b.id} bucket={b} accounts={data.accounts} onAdd={() => setMove({ from: null, to: b.id })} />
              ))}
            </Grid>
          )}

          <SectionTitle title="How your accounts are split" />
          <Card>
            <T variant="caption" style={{ marginBottom: space.lg }}>
              Every dollar in a fundable account belongs to exactly one bucket or stays unassigned, so nothing is counted twice.
            </T>
            <View style={{ gap: space.xl }}>
              {fundable.map((a) => (
                <AccountSplit key={a.id} account={a} data={data} onFix={() => setFixing(a.id)} />
              ))}
            </View>
          </Card>
        </>
      )}

      {move && <MoveMoneySheet visible onClose={() => setMove(null)} data={data} from={move.from} to={move.to} />}
      <BucketFormSheet visible={creating} onClose={() => setCreating(false)} unassigned={data.totals.unassigned} />
      <ShortfallSheet visible={!!fixing} onClose={() => setFixing(null)} data={data} accountId={fixing} />
      <LeftoverSharesSheet visible={sharing} onClose={() => setSharing(false)} />
    </Screen>
  );
}

function SummaryCard({ data }: { data: BucketsResponse }) {
  const total = data.totals.allocated + data.totals.unassigned;
  return (
    <Card style={{ height: '100%' }}>
      <T variant="overline">Total set aside</T>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm, marginTop: 6, flexWrap: 'wrap' }}>
        <T variant="display" style={font.numeric}>{money(data.totals.allocated)}</T>
        <T variant="caption">of {money(total)} in fundable accounts</T>
      </View>
      <View style={{ marginTop: space.lg }}>
        <StackedBar
          height={14}
          segments={[...data.buckets.map((b) => ({ value: b.balance, color: b.color })), { value: data.totals.unassigned, color: '#CBD5E1' }]}
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.lg }}>
        {data.buckets.map((b) => (
          <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: b.color }} />
            <T variant="caption">{b.name}</T>
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: '#CBD5E1' }} />
          <T variant="caption">Unassigned</T>
        </View>
      </View>
      <View style={{ flex: 1, minHeight: space.lg }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space.md }}>
        <Ionicons name="checkmark-circle" size={18} color={data.totals.shortfall > 0 ? colors.danger : colors.success} />
        <T variant="caption" style={{ flex: 1 }}>
          {data.totals.shortfall > 0
            ? `${money(data.totals.shortfall)} of bucket money isn't backed by real money. Fix it below.`
            : `${total > 0 ? Math.round((data.totals.allocated / total) * 100) : 0}% of your money has a job, and every bucket is fully backed by real money.`}
        </T>
      </View>
    </Card>
  );
}

function UnassignedCard({ data, onAssign }: { data: BucketsResponse; onAssign: () => void }) {
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  return (
    <LinearGradient colors={gradients.unassigned} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: radius.lg, padding: space.lg, height: '100%' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="file-tray-outline" size={16} color="rgba(255,255,255,0.7)" />
        <T variant="overline" color="rgba(255,255,255,0.7)">Unassigned</T>
      </View>
      <T variant="h1" color="#fff" style={[{ marginTop: 6 }, font.numeric]}>{money(data.totals.unassigned)}</T>
      <T variant="caption" color="rgba(255,255,255,0.65)" style={{ marginTop: 2 }}>Not set aside for anything yet</T>
      <View style={{ marginTop: space.md, gap: 6 }}>
        {data.unassigned.byAccount.length === 0 ? (
          <T variant="caption" color="rgba(255,255,255,0.65)">Every dollar has a job 🎉</T>
        ) : (
          data.unassigned.byAccount.map((u) => {
            const a = byId.get(u.accountId);
            return (
              <View key={u.accountId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: a ? accountColor(a) : '#fff' }} />
                <T variant="caption" color="rgba(255,255,255,0.85)" style={{ flex: 1 }} numberOfLines={1}>{a?.name}</T>
                <T variant="caption" color="#fff" style={[{ fontWeight: font.semibold }, font.numeric]}>{money(u.amount)}</T>
              </View>
            );
          })
        )}
      </View>
      {data.totals.unassigned > 0 && (
        <Button title="Assign money" icon="arrow-forward" variant="light" size="sm" onPress={onAssign} style={{ alignSelf: 'flex-start', marginTop: space.lg }} />
      )}
    </LinearGradient>
  );
}

function BucketCard({ bucket: b, accounts, onAdd }: { bucket: Bucket; accounts: Account[]; onAdd: () => void }) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const progress = b.targetAmount ? b.balance / b.targetAmount : null;
  const months = b.targetDate ? monthsUntil(b.targetDate) : null;
  const perMonth = b.targetAmount && months && months > 0 && b.balance < b.targetAmount ? Math.ceil((b.targetAmount - b.balance) / months) : null;
  return (
    <Card onPress={() => openDetail(`/buckets/${b.id}`)} style={{ minHeight: 210 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: `${b.color}1F`, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 24 }}>{b.icon}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="h3" numberOfLines={1}>{b.name}</T>
          <T variant="caption" numberOfLines={1}>
            {b.targetDate ? `By ${shortDate(b.targetDate)}` : b.targetAmount ? `Goal ${money(b.targetAmount, { whole: true })}` : 'No target'}
            {b.leftoverShare ? ` · ${b.leftoverShare}% of leftover` : ''}
          </T>
        </View>
        <Pressable onPress={onAdd} hitSlop={8} style={({ hovered }: any) => ({ width: 34, height: 34, borderRadius: 17, backgroundColor: hovered ? `${b.color}33` : `${b.color}1F`, alignItems: 'center', justifyContent: 'center' })} accessibilityLabel={`Add money to ${b.name}`}>
          <Ionicons name="add" size={20} color={b.color} />
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: space.lg }}>
        <T variant="h1" style={font.numeric}>{money(b.balance)}</T>
        {b.targetAmount ? <T variant="caption">/ {money(b.targetAmount, { whole: true })}</T> : null}
      </View>
      {progress !== null && (
        <View style={{ marginTop: space.sm, gap: 6 }}>
          <ProgressBar value={progress} color={b.color} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T variant="caption">{Math.min(100, Math.round(progress * 100))}% there</T>
            {perMonth ? <T variant="caption">{money(perMonth, { whole: true })}/mo to stay on track</T> : progress >= 1 ? <Badge label="Goal reached" tone="success" icon="checkmark" /> : null}
          </View>
        </View>
      )}

      <View style={{ flex: 1 }} />
      <View style={{ marginTop: space.lg, gap: 8 }}>
        <T variant="overline">Held in</T>
        {b.allocations.length === 0 ? (
          <T variant="caption">Empty. Tap + to add money</T>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {b.allocations.map((al) => {
              const a = byId.get(al.accountId);
              return (
                <View key={al.accountId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: a ? accountColor(a) : colors.unassigned }} />
                  <T variant="caption" style={{ fontSize: 12 }}>{a?.name ?? 'Account'} · {money(al.amount, { whole: al.amount >= 100000 })}</T>
                </View>
              );
            })}
          </View>
        )}
        {b.unbacked > 0 && <Badge label={`${money(b.unbacked)} not backed`} tone="danger" icon="alert-circle" />}
      </View>
    </Card>
  );
}

function AccountSplit({ account: a, data, onFix }: { account: Account; data: BucketsResponse; onFix: () => void }) {
  const parts = data.buckets
    .map((b) => ({ b, amount: b.allocations.find((x) => x.accountId === a.id)?.amount ?? 0 }))
    .filter((p) => p.amount > 0);
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: accountColor(a) }} />
        <Pressable onPress={() => openDetail(`/accounts/${a.id}`)} style={{ flex: 1 }}>
          <T variant="bodyStrong" numberOfLines={1}>{a.name}</T>
        </Pressable>
        {a.shortfall > 0 ? (
          <Pressable onPress={onFix}>
            <Badge label={`Short ${money(a.shortfall)} · Fix`} tone="danger" icon="alert-circle" />
          </Pressable>
        ) : null}
        <T variant="bodyStrong" style={font.numeric}>{money(a.balance)}</T>
      </View>
      <StackedBar height={12} segments={[...parts.map((p) => ({ value: p.amount, color: p.b.color })), { value: a.unassigned, color: '#CBD5E1' }]} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: 4, marginTop: 8 }}>
        {parts.map((p) => (
          <T key={p.b.id} variant="caption" style={{ fontSize: 12 }}>
            {p.b.icon} {p.b.name} <Text style={{ fontWeight: '600', color: colors.text }}>{money(p.amount)}</Text>
          </T>
        ))}
        <T variant="caption" style={{ fontSize: 12 }}>
          Unassigned <Text style={{ fontWeight: '600', color: colors.text }}>{money(a.unassigned)}</Text>
        </T>
      </View>
    </View>
  );
}
