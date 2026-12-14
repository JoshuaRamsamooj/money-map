import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Banner, Button, Input, Sheet, StackedBar, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation, useBuckets, useBudgets } from '@/lib/queries';
import { money } from '@/lib/format';
import { colors, font, radius, space } from '@/theme';

/**
 * How each month's leftover is split into buckets. Shares are whole percents; whatever isn't
 * shared stays Unassigned. Amounts preview the split of the planned monthly leftover.
 */
export function LeftoverSharesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const buckets = useBuckets().data?.buckets ?? [];
  const plan = useBudgets().data?.plan;
  const planned = Math.max(plan?.surplus ?? 0, 0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(Object.fromEntries(buckets.map((b) => [b.id, b.leftoverShare ? String(b.leftoverShare) : ''])));
    setError(null);
    // Only reset when the sheet opens, not on every background refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pct = (id: string) => {
    const v = (values[id] ?? '').trim();
    return v === '' ? 0 : /^\d+$/.test(v) ? Number(v) : NaN;
  };
  const total = buckets.reduce((t, b) => t + (Number.isNaN(pct(b.id)) ? 0 : pct(b.id)), 0);
  const invalid = buckets.some((b) => Number.isNaN(pct(b.id)) || pct(b.id) > 100);

  const save = useApiMutation(() =>
    api('/buckets/leftover-shares', { method: 'PUT', body: { shares: buckets.map((b) => ({ bucketId: b.id, percent: pct(b.id) })) } }),
  );
  const submit = () => {
    setError(null);
    if (invalid) return setError('Use whole percents from 0 to 100');
    if (total > 100) return setError(`Shares add up to ${total}%; keep them at 100% or less`);
    save.mutate(undefined, { onSuccess: onClose, onError: (e) => setError(e.message) });
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Leftover plan"
      subtitle="When you close a month, what's left after spending is split into your buckets by these shares. Whatever isn't shared stays Unassigned."
      footer={<Button title="Save plan" onPress={submit} loading={save.isPending} size="lg" full />}
    >
      {error && <Banner tone="danger" title={error} />}
      {buckets.length === 0 ? (
        <T variant="caption">Create a bucket first, then choose how much of each month's leftover it gets.</T>
      ) : (
        <>
          <StackedBar
            height={12}
            segments={[...buckets.map((b) => ({ value: Number.isNaN(pct(b.id)) ? 0 : pct(b.id), color: b.color })), { value: Math.max(100 - total, 0), color: '#CBD5E1' }]}
          />
          <T variant="caption" style={{ marginTop: 6, marginBottom: space.lg }}>
            {planned > 0 ? `Based on your planned leftover of ${money(planned)}/mo. ` : ''}
            {total <= 100 ? `${100 - total}% stays Unassigned${planned > 0 ? ` (${money(Math.round((planned * (100 - total)) / 100))})` : ''}.` : `${total}% is more than 100%.`}
          </T>
          {buckets.map((b) => {
            const p = pct(b.id);
            return (
              <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: `${b.color}1F`, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 20 }}>{b.icon}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="bodyStrong" numberOfLines={1}>{b.name}</T>
                  <T variant="caption" style={font.numeric}>
                    {planned > 0 && !Number.isNaN(p) && p > 0 ? `≈ ${money(Math.round((planned * p) / 100))}/mo` : 'No share'}
                  </T>
                </View>
                <Input
                  value={values[b.id] ?? ''}
                  onChangeText={(v) => setValues((cur) => ({ ...cur, [b.id]: v }))}
                  placeholder="0"
                  keyboardType="number-pad"
                  inputMode="numeric"
                  style={{ width: 92, marginBottom: 0 }}
                />
                <T variant="body" color={colors.textMuted}>%</T>
              </View>
            );
          })}
          {/* Unassigned takes whatever the buckets don't, so it's shown but not typed in. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm }}>
            <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: `${colors.unassigned}26`, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20 }}>🗂️</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="bodyStrong" numberOfLines={1}>Unassigned</T>
              <T variant="caption" style={font.numeric}>
                {"Whatever isn't shared"}{planned > 0 && total < 100 ? ` · ≈ ${money(Math.round((planned * (100 - total)) / 100))}/mo` : ''}
              </T>
            </View>
            <View style={{ width: 92, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, justifyContent: 'center', paddingHorizontal: space.md }}>
              <T variant="body" style={[font.numeric, { fontSize: 16 }]} color={total > 100 ? colors.danger : colors.text}>{Math.max(100 - total, 0)}</T>
            </View>
            <T variant="body" color={colors.textMuted}>%</T>
          </View>
        </>
      )}
    </Sheet>
  );
}
