import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Banner, Button, Input, MoneyInput, Segmented, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/queries';
import { proportionalSplit, sourceCapacity, sum } from '@/lib/allocation';
import { accountColor, centsToInput, money, parseMoney } from '@/lib/format';
import type { BucketsResponse } from '@/lib/types';
import { colors, font, radius, space } from '@/theme';

type Endpoint = string | null; // bucket id, or null for Unassigned

interface Props {
  visible: boolean;
  onClose: () => void;
  data: BucketsResponse;
  from?: Endpoint;
  to?: Endpoint;
  title?: string;
}

export function MoveMoneySheet({ visible, onClose, data, from: initialFrom = null, to: initialTo, title }: Props) {
  const firstBucket = data.buckets[0]?.id ?? null;
  const [from, setFrom] = useState<Endpoint>(initialFrom);
  const [to, setTo] = useState<Endpoint>(initialTo !== undefined ? initialTo : initialFrom === null ? firstBucket : null);
  const [amountText, setAmountText] = useState('');
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [manual, setManual] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setFrom(initialFrom);
      setTo(initialTo !== undefined ? initialTo : initialFrom === null ? firstBucket : null);
      setAmountText('');
      setManual({});
      setMode('auto');
      setNote('');
      setError(null);
    }
  }, [visible, initialFrom, initialTo, firstBucket]);

  const accountsById = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);
  const capacity = useMemo(() => sourceCapacity(data, from), [data, from]);
  const available = sum(capacity);

  const manualLegs = useMemo(() => {
    const m = new Map<string, number>();
    for (const [acc, txt] of Object.entries(manual)) {
      const c = parseMoney(txt);
      if (c && c > 0) m.set(acc, c);
    }
    return m;
  }, [manual]);

  const amount = mode === 'auto' ? (parseMoney(amountText) ?? 0) : sum(manualLegs);
  const legs = mode === 'auto' ? proportionalSplit(amount, capacity) : manualLegs;
  const overLeg = mode === 'manual' && [...manualLegs].some(([acc, v]) => v > (capacity.get(acc) ?? 0));
  const tooMuch = amount > available;

  const label = (e: Endpoint) => (e === null ? 'Unassigned' : (data.buckets.find((b) => b.id === e)?.name ?? 'Bucket'));
  const balanceOf = (e: Endpoint) => (e === null ? data.totals.unassigned : (data.buckets.find((b) => b.id === e)?.balance ?? 0));

  const mutation = useApiMutation(() =>
    api('/buckets/transfer', {
      body: {
        from,
        to,
        note: note || undefined,
        ...(mode === 'auto' ? { amount } : { legs: [...manualLegs].map(([accountId, amt]) => ({ accountId, amount: amt })) }),
      },
    }),
  );

  const submit = async () => {
    setError(null);
    try {
      await mutation.mutateAsync();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const endpoints: Endpoint[] = [null, ...data.buckets.map((b) => b.id)];
  const canSubmit = from !== to && amount > 0 && !tooMuch && !overLeg;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title ?? 'Move money'}
      subtitle="Buckets are virtual. Your real account balances don't change. Only who the money is set aside for does."
      width={600}
      footer={
        <Button
          title={amount > 0 ? `Move ${money(amount)}` : 'Move money'}
          onPress={submit}
          loading={mutation.isPending}
          disabled={!canSubmit}
          size="lg"
          full
        />
      }
    >
      {error && <Banner tone="danger" title={error} />}

      <T variant="label" style={{ marginBottom: 8 }}>From</T>
      <EndpointPicker endpoints={endpoints} value={from} onChange={(e) => { setFrom(e); setManual({}); if (e === to) setTo(endpoints.find((x) => x !== e) ?? null); }} data={data} />

      <View style={{ alignItems: 'center', marginVertical: space.sm }}>
        <Pressable
          onPress={() => { setFrom(to); setTo(from); setManual({}); }}
          style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}
          accessibilityLabel="Swap"
        >
          <Ionicons name="swap-vertical" size={18} color={colors.primary} />
        </Pressable>
      </View>

      <T variant="label" style={{ marginBottom: 8 }}>To</T>
      <EndpointPicker endpoints={endpoints.filter((e) => e !== from)} value={to} onChange={setTo} data={data} />

      <View style={{ height: space.xl }} />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <T variant="label">Take it from</T>
        <View style={{ width: 230 }}>
          <Segmented
            options={[{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Pick accounts' }]}
            value={mode}
            onChange={(m) => {
              setMode(m);
              if (m === 'manual' && amount > 0) {
                const split = proportionalSplit(amount, capacity);
                setManual(Object.fromEntries([...split].map(([k, v]) => [k, centsToInput(v)])));
              }
            }}
          />
        </View>
      </View>

      {capacity.size === 0 ? (
        <Banner tone="warning" title={`Nothing available in ${label(from)}`} message={from === null ? 'All your money is already assigned to buckets, or you have no savings/chequing accounts yet.' : 'This bucket is empty.'} />
      ) : mode === 'auto' ? (
        <>
          <MoneyInput
            value={amountText}
            onChangeText={setAmountText}
            error={tooMuch ? `Only ${money(available)} available in ${label(from)}` : null}
            hint={`${money(available)} available in ${label(from)}`}
            style={{ marginBottom: space.sm }}
          />
          <Pressable onPress={() => setAmountText(centsToInput(available))} style={{ alignSelf: 'flex-start', marginBottom: space.lg }}>
            <T variant="caption" color={colors.primary} style={{ fontWeight: font.semibold }}>Use all {money(available)}</T>
          </Pressable>
          {amount > 0 && !tooMuch && (
            <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space.md, gap: 8, marginBottom: space.lg }}>
              <T variant="caption">Split in proportion to what's available in each account:</T>
              {[...legs].map(([acc, v]) => {
                const a = accountsById.get(acc);
                return (
                  <View key={acc} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: a ? accountColor(a) : colors.unassigned }} />
                    <T variant="body" style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>{a?.name ?? 'Account'}</T>
                    <T variant="bodyStrong" style={{ fontSize: 14 }}>{money(v)}</T>
                  </View>
                );
              })}
            </View>
          )}
        </>
      ) : (
        <View style={{ gap: space.sm, marginBottom: space.lg }}>
          {[...capacity].map(([acc, cap]) => {
            const a = accountsById.get(acc);
            const v = manualLegs.get(acc) ?? 0;
            const over = v > cap;
            return (
              <View key={acc} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: over ? colors.danger : colors.border }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: a ? accountColor(a) : colors.unassigned }} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{a?.name ?? 'Account'}</T>
                  <Pressable onPress={() => setManual((m) => ({ ...m, [acc]: centsToInput(cap) }))}>
                    <T variant="caption" color={over ? colors.danger : colors.textMuted}>{money(cap)} available · tap for max</T>
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', width: 120, height: 40, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10 }}>
                  <Text style={{ color: colors.textMuted }}>$</Text>
                  <TextInput
                    value={manual[acc] ?? ''}
                    onChangeText={(t) => setManual((m) => ({ ...m, [acc]: t }))}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    placeholder="0.00"
                    placeholderTextColor={colors.textSubtle}
                    style={[{ flex: 1, minWidth: 0, width: '100%', fontSize: 15, color: colors.text, textAlign: 'right' }, { outlineStyle: 'none' } as any]}
                  />
                </View>
              </View>
            );
          })}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 }}>
            <T variant="label">Total</T>
            <T variant="bodyStrong">{money(amount)}</T>
          </View>
        </View>
      )}

      {amount > 0 && from !== to && !tooMuch && !overLeg && (
        <View style={{ flexDirection: 'row', gap: space.md, marginBottom: space.lg }}>
          <AfterCard label={label(from)} before={balanceOf(from)} after={balanceOf(from) - amount} />
          <AfterCard label={label(to)} before={balanceOf(to)} after={balanceOf(to) + amount} />
        </View>
      )}

      <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. November savings" />
    </Sheet>
  );
}

function AfterCard({ label, before, after }: { label: string; before: number; after: number }) {
  const up = after > before;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space.md }}>
      <T variant="caption" numberOfLines={1}>{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
        <T variant="caption" style={{ textDecorationLine: 'line-through' }}>{money(before)}</T>
        <Ionicons name="arrow-forward" size={12} color={colors.textSubtle} />
        <T variant="bodyStrong" color={up ? colors.success : colors.text}>{money(after)}</T>
      </View>
    </View>
  );
}

function EndpointPicker({ endpoints, value, onChange, data }: { endpoints: Endpoint[]; value: Endpoint; onChange: (e: Endpoint) => void; data: BucketsResponse }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>
      {endpoints.map((e) => {
        const b = e ? data.buckets.find((x) => x.id === e) : null;
        const active = e === value;
        const color = b?.color ?? '#334155';
        return (
          <Pressable
            key={e ?? 'unassigned'}
            onPress={() => onChange(e)}
            style={{
              minWidth: 130,
              padding: space.md,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: active ? color : colors.border,
              backgroundColor: active ? `${color}10` : colors.surface,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {b ? <Text style={{ fontSize: 16 }}>{b.icon}</Text> : <Ionicons name="file-tray-outline" size={16} color={colors.textMuted} />}
              <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14, maxWidth: 140 }}>{b?.name ?? 'Unassigned'}</T>
            </View>
            <T variant="caption" style={{ marginTop: 4 }}>{money(b ? b.balance : data.totals.unassigned)}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
