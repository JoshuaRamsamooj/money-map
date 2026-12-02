import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Banner, Button, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/queries';
import { proportionalSplit } from '@/lib/allocation';
import { money } from '@/lib/format';
import type { BucketsResponse } from '@/lib/types';
import { colors, radius, space } from '@/theme';

/** Resolve an account whose buckets claim more money than it actually holds. */
export function ShortfallSheet({ visible, onClose, data, accountId }: { visible: boolean; onClose: () => void; data: BucketsResponse; accountId: string | null }) {
  const account = data.accounts.find((a) => a.id === accountId);
  const coverOptions = data.accounts.filter((a) => a.fundable && a.id !== accountId && a.unassigned >= (account?.shortfall ?? Infinity));
  const [strategy, setStrategy] = useState<'reduce' | 'cover'>('reduce');
  const [cover, setCover] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setStrategy(coverOptions.length ? 'cover' : 'reduce');
      setCover(coverOptions[0]?.id ?? null);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, accountId]);

  const cuts = useMemo(() => {
    if (!account) return [];
    const claims = new Map<string, number>();
    data.buckets.forEach((b) => {
      const v = b.allocations.find((x) => x.accountId === account.id)?.amount ?? 0;
      if (v > 0) claims.set(b.id, v);
    });
    return [...proportionalSplit(account.shortfall, claims)].map(([bucketId, amount]) => ({ bucket: data.buckets.find((b) => b.id === bucketId)!, amount }));
  }, [account, data.buckets]);

  const mutation = useApiMutation(() => api('/buckets/resolve', { body: { accountId, strategy, coverAccountId: strategy === 'cover' ? cover : undefined } }));
  if (!account) return null;

  const submit = async () => {
    setError(null);
    try {
      await mutation.mutateAsync();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const Option = ({ value, icon, title, text, disabled }: { value: 'reduce' | 'cover'; icon: any; title: string; text: string; disabled?: boolean }) => (
    <Pressable
      disabled={disabled}
      onPress={() => setStrategy(value)}
      style={{ flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: strategy === value ? colors.primary : colors.border, backgroundColor: strategy === value ? colors.primarySoft : colors.surface, opacity: disabled ? 0.5 : 1, marginBottom: space.md }}
    >
      <Ionicons name={icon} size={22} color={strategy === value ? colors.primary : colors.textMuted} />
      <View style={{ flex: 1 }}>
        <T variant="bodyStrong">{title}</T>
        <T variant="caption" style={{ marginTop: 2 }}>{text}</T>
      </View>
      <Ionicons name={strategy === value ? 'radio-button-on' : 'radio-button-off'} size={20} color={strategy === value ? colors.primary : colors.borderStrong} />
    </Pressable>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Fix ${account.name}`}
      subtitle={`Your buckets count on ${money(account.allocated)} in this account, but it only holds ${money(Math.max(account.balance, 0))}. ${money(account.shortfall)} of your bucket money isn't really there.`}
      footer={<Button title="Fix it" onPress={submit} loading={mutation.isPending} disabled={strategy === 'cover' && !cover} size="lg" full />}
    >
      {error && <Banner tone="danger" title={error} />}
      <Option
        value="cover"
        icon="swap-horizontal-outline"
        title="Cover it from another account"
        text={coverOptions.length ? 'Keep every bucket balance. The missing part is backed by unassigned money in another account.' : `No other account has ${money(account.shortfall)} unassigned.`}
        disabled={!coverOptions.length}
      />
      {strategy === 'cover' && coverOptions.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: space.lg, marginLeft: space.xl }}>
          {coverOptions.map((a) => (
            <Pressable
              key={a.id}
              onPress={() => setCover(a.id)}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1.5, borderColor: cover === a.id ? colors.primary : colors.border }}
            >
              <Text style={{ fontWeight: '600', color: colors.text }}>{a.name}</Text>
              <T variant="caption">{money(a.unassigned)} unassigned</T>
            </Pressable>
          ))}
        </View>
      )}
      <Option value="reduce" icon="trending-down-outline" title="Reduce my buckets" text="Lower each bucket that uses this account, in proportion to its size." />
      {strategy === 'reduce' && (
        <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space.md, gap: 8 }}>
          {cuts.map(({ bucket, amount }) => (
            <View key={bucket.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text>{bucket.icon}</Text>
              <T variant="body" style={{ flex: 1, fontSize: 14 }}>{bucket.name}</T>
              <T variant="bodyStrong" color={colors.danger} style={{ fontSize: 14 }}>-{money(amount)}</T>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}
