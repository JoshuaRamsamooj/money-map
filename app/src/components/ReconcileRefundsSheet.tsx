import { useState } from 'react';
import { View } from 'react-native';
import { Button, Divider, EmptyState, Loading, Money, Sheet, T } from './ui';
import { CandidateRow, RefundCandidateList, useLinkRefund } from './RefundMatch';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useApiMutation, useUnmatchedRefunds } from '@/lib/queries';
import type { UnmatchedRefund } from '@/lib/types';
import { colors, radius, space } from '@/theme';

/** Work through money that came back but isn't matched to a purchase yet. */
export function ReconcileRefundsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const q = useUnmatchedRefunds();
  const refunds = q.data?.refunds ?? [];
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Match refunds"
      subtitle="Link each refund to the purchase it reverses. Budgets then take it off that purchase's period instead of the day the money came back."
      width={600}
      footer={<Button title="Done" variant="secondary" onPress={onClose} full />}
    >
      {q.isLoading ? (
        <Loading />
      ) : refunds.length === 0 ? (
        <EmptyState icon="checkmark-done-outline" title="All refunds are matched" message="Nothing left to reconcile." />
      ) : (
        refunds.map((r, i) => (
          <View key={r.transaction.id}>
            {i > 0 && <Divider style={{ marginVertical: space.md }} />}
            <RefundItem item={r} />
          </View>
        ))
      )}
    </Sheet>
  );
}

function RefundItem({ item: { transaction: t, suggestion } }: { item: UnmatchedRefund }) {
  const [browsing, setBrowsing] = useState(false);
  const link = useLinkRefund();
  const markIncome = useApiMutation(() => api(`/transactions/${t.id}`, { method: 'PATCH', body: { category: 'Income' } }));
  const [error, setError] = useState<string | null>(null);
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="bodyStrong" numberOfLines={1}>{t.description}</T>
          <T variant="caption">{shortDate(t.date)} · {t.accountName} · {t.category}</T>
        </View>
        <Money cents={t.amount} sign color={colors.success} />
      </View>
      {error && <T variant="caption" color={colors.danger} style={{ marginTop: 4 }}>{error}</T>}

      <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.xs, marginTop: space.sm }}>
        {browsing ? (
          <RefundCandidateList refund={t} />
        ) : suggestion ? (
          <>
            <T variant="overline" style={{ marginTop: space.sm }}>Best match</T>
            <CandidateRow
              c={suggestion}
              busy={link.isPending}
              onPress={() => link.mutate({ refundId: t.id, originalId: suggestion.id }, { onError: (e) => setError(e.message) })}
            />
          </>
        ) : (
          <T variant="caption" style={{ paddingVertical: space.sm }}>No purchase with this amount or merchant in the last 6 months.</T>
        )}
      </View>

      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
        {!browsing && suggestion && <Button title="Other purchases" size="sm" variant="ghost" icon="search-outline" onPress={() => setBrowsing(true)} />}
        <Button
          title="Not a refund"
          size="sm"
          variant="ghost"
          icon="cash-outline"
          loading={markIncome.isPending}
          onPress={() => markIncome.mutate(undefined, { onError: (e) => setError(e.message) })}
        />
      </View>
    </View>
  );
}
