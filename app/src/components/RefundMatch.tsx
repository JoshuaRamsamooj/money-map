import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Banner, Button, IconBubble, T, type IconName } from './ui';
import { api } from '@/lib/api';
import { categoryMeta, money, shortDate } from '@/lib/format';
import { useApiMutation, useRefundCandidates } from '@/lib/queries';
import type { RefundCandidate, Transaction } from '@/lib/types';
import { colors, radius, space } from '@/theme';

/** Money in that could be a refund: not a transfer between your own accounts. */
export const canBeRefund = (t: Transaction) => t.amount > 0 && t.category !== 'Transfer';

export function useLinkRefund() {
  return useApiMutation((v: { refundId: string; originalId: string }) =>
    api(`/transactions/${v.refundId}/refund-of`, { method: 'PUT', body: { originalId: v.originalId } }),
  );
}

export function CandidateRow({ c, onPress, busy, action = 'Match' }: { c: RefundCandidate; onPress: () => void; busy?: boolean; action?: string }) {
  const meta = categoryMeta(c.category);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <IconBubble icon={meta.icon as IconName} color={meta.color} size={36} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{c.description}</T>
        <T variant="caption" numberOfLines={1} style={{ fontSize: 12 }}>
          {shortDate(c.date)} · {money(c.amount)}
          {c.refundable !== -c.amount ? ` · ${money(c.refundable)} left to refund` : ''}
        </T>
        {c.reasons.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
            {c.reasons.map((r) => <Badge key={r} label={r} tone={r === 'Exact amount' || r === 'Same merchant' ? 'primary' : 'neutral'} />)}
          </View>
        )}
      </View>
      <Button title={action} size="sm" variant="secondary" onPress={onPress} loading={busy} />
    </View>
  );
}

/** Purchases this refund could be returning, best match first. Tapping one links them. */
export function RefundCandidateList({ refund, onLinked }: { refund: Transaction; onLinked?: () => void }) {
  const q = useRefundCandidates(refund.id);
  const link = useLinkRefund();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (q.isLoading) return <ActivityIndicator color={colors.primary} style={{ marginVertical: space.lg }} />;
  if (q.error) return <T variant="caption" color={colors.danger}>{(q.error as Error).message}</T>;
  const candidates = q.data?.candidates ?? [];
  if (!candidates.length) {
    return <T variant="caption">No purchases in the last 6 months match this amount or merchant.</T>;
  }
  return (
    <View>
      {error && <Banner tone="danger" title={error} />}
      {candidates.map((c) => (
        <CandidateRow
          key={c.id}
          c={c}
          busy={link.isPending && pending === c.id}
          onPress={() => {
            setError(null);
            setPending(c.id);
            link.mutate({ refundId: refund.id, originalId: c.id }, { onSuccess: () => onLinked?.(), onError: (e) => setError(e.message) });
          }}
        />
      ))}
    </View>
  );
}

/** Refund details for the transaction sheet: what a refund reverses, or how much of a purchase came back. */
export function RefundSection({ txn, onChanged }: { txn: Transaction; onChanged: () => void }) {
  const unlink = useApiMutation(() => api(`/transactions/${txn.id}/refund-of`, { method: 'DELETE' }));
  const [matching, setMatching] = useState(false);

  if (txn.amount < 0) {
    if (!txn.refunded) return null;
    const full = txn.refunded >= -txn.amount;
    return (
      <View style={boxStyle}>
        <Ionicons name="return-down-back-outline" size={20} color={colors.success} />
        <View style={{ flex: 1 }}>
          <T variant="bodyStrong">{full ? 'Fully refunded' : `${money(txn.refunded)} refunded`}</T>
          <T variant="caption">
            {full ? 'Budgets count this purchase as $0.' : `Budgets count ${money(-txn.amount - txn.refunded)} of ${money(-txn.amount)}.`}
          </T>
        </View>
      </View>
    );
  }
  if (!canBeRefund(txn)) return null;

  if (txn.refundOf) {
    const o = txn.refundOf;
    return (
      <View style={boxStyle}>
        <Ionicons name="link-outline" size={20} color={colors.primary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="overline">Refund of</T>
          <T variant="bodyStrong" numberOfLines={1}>{o.description}</T>
          <T variant="caption">
            {shortDate(o.date)} · {money(o.amount)} · {o.category}
          </T>
          <T variant="caption" style={{ marginTop: 4 }}>Budgets credit this refund to the purchase's period, not the day it arrived.</T>
        </View>
        <Button title="Unlink" size="sm" variant="secondary" loading={unlink.isPending} onPress={() => unlink.mutate(undefined, { onSuccess: onChanged })} />
      </View>
    );
  }

  return (
    <View style={{ marginTop: space.xl }}>
      <Pressable onPress={() => setMatching((m) => !m)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <T variant="label" style={{ flex: 1 }}>Is this a refund?</T>
        <Ionicons name={matching ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>
      {matching ? (
        <>
          <T variant="caption" style={{ marginBottom: space.sm }}>
            Match it to the purchase it reverses. Budgets will take it off that purchase instead of counting it in the period it arrived.
          </T>
          <RefundCandidateList refund={txn} onLinked={onChanged} />
        </>
      ) : (
        <T variant="caption">Match it to the original purchase so budgets reconcile it.</T>
      )}
    </View>
  );
}

const boxStyle = {
  flexDirection: 'row' as const,
  alignItems: 'flex-start' as const,
  gap: space.md,
  backgroundColor: colors.surfaceAlt,
  borderRadius: radius.lg,
  padding: space.lg,
  marginTop: space.xl,
};
