import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Banner, Button, MoneyInput, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/queries';
import { accountColor, centsToInput, money, parseMoney } from '@/lib/format';
import type { Account, Bucket } from '@/lib/types';
import { colors, radius, space } from '@/theme';

/** Change which real account backs a bucket, e.g. move the car fund from chequing into high-interest savings. */
export function BucketRebalanceSheet({ visible, onClose, bucket, accounts }: { visible: boolean; onClose: () => void; bucket: Bucket; accounts: Account[] }) {
  const sources = bucket.allocations.filter((a) => a.amount > 0);
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setFromId(sources[0]?.accountId ?? null);
      setToId(null);
      setAmountText('');
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const byId = new Map(accounts.map((a) => [a.id, a]));
  const fromAmount = sources.find((s) => s.accountId === fromId)?.amount ?? 0;
  const targets = accounts.filter((a) => a.fundable && a.id !== fromId);
  const to = toId ? byId.get(toId) : undefined;
  const max = Math.min(fromAmount, to?.unassigned ?? fromAmount);
  const amount = parseMoney(amountText) ?? 0;

  const mutation = useApiMutation(() => api(`/buckets/${bucket.id}/rebalance`, { body: { fromAccountId: fromId, toAccountId: toId, amount } }));
  const submit = async () => {
    setError(null);
    try {
      await mutation.mutateAsync();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const AccountOption = ({ a, selected, onPress, caption, disabled }: { a: Account; selected: boolean; onPress: () => void; caption: string; disabled?: boolean }) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primarySoft : colors.surface, opacity: disabled ? 0.45 : 1, marginBottom: space.sm }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: accountColor(a) }} />
      <T variant="bodyStrong" style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>{a.name}</T>
      <T variant="caption">{caption}</T>
    </Pressable>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Change accounts"
      subtitle={`Keep ${bucket.name} at ${money(bucket.balance)}, but change which real account holds the money.`}
      footer={<Button title={amount > 0 ? `Move ${money(amount)} of backing` : 'Move backing'} onPress={submit} loading={mutation.isPending} disabled={!fromId || !toId || amount <= 0 || amount > max} size="lg" full />}
    >
      {error && <Banner tone="danger" title={error} />}
      {sources.length === 0 ? (
        <Banner tone="primary" title="This bucket is empty" message="Add money to it first." />
      ) : (
        <>
          <T variant="label" style={{ marginBottom: 8 }}>Currently held in</T>
          {sources.map((s) => {
            const a = byId.get(s.accountId);
            return a ? <AccountOption key={a.id} a={a} selected={fromId === a.id} onPress={() => setFromId(a.id)} caption={money(s.amount)} /> : null;
          })}
          <View style={{ alignItems: 'center', marginVertical: space.sm }}>
            <Ionicons name="arrow-down" size={20} color={colors.textSubtle} />
          </View>
          <T variant="label" style={{ marginBottom: 8 }}>Move it to</T>
          {targets.map((a) => (
            <AccountOption key={a.id} a={a} selected={toId === a.id} onPress={() => setToId(a.id)} caption={`${money(a.unassigned)} free`} disabled={a.unassigned <= 0} />
          ))}
          <View style={{ height: space.md }} />
          <MoneyInput
            label="Amount"
            value={amountText}
            onChangeText={setAmountText}
            error={amount > max && toId ? `At most ${money(max)}` : null}
            hint={toId ? `Up to ${money(max)}` : 'Pick a destination account'}
          />
          {toId && max > 0 && (
            <Pressable onPress={() => setAmountText(centsToInput(max))} style={{ alignSelf: 'flex-start', marginTop: -8 }}>
              <T variant="caption" color={colors.primary} style={{ fontWeight: '600' }}>Use max {money(max)}</T>
            </Pressable>
          )}
        </>
      )}
    </Sheet>
  );
}
