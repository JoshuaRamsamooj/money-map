import { Pressable, View } from 'react-native';
import { IconBubble, Money, T, type IconName } from './ui';
import { categoryMeta, money } from '@/lib/format';
import type { Transaction } from '@/lib/types';
import { colors, space } from '@/theme';

export function TransactionRow({ txn, onPress, showAccount = true }: { txn: Transaction; onPress?: () => void; showAccount?: boolean }) {
  const meta = categoryMeta(txn.category);
  const isTransfer = txn.category === 'Transfer';
  const amountColor = isTransfer ? colors.textMuted : txn.amount > 0 ? colors.success : colors.text;
  const refundNote = txn.refundOf
    ? `Refund of ${txn.refundOf.description}`
    : txn.refunded > 0
      ? txn.refunded >= -txn.amount
        ? 'Refunded'
        : `${money(txn.refunded)} refunded`
      : null;
  const subtitle = [refundNote ?? txn.category, showAccount ? txn.accountName : null, txn.notes].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed, hovered }: any) => [
        { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.sm, marginHorizontal: -space.sm, borderRadius: 10 },
        hovered && onPress && { backgroundColor: colors.surfaceAlt },
        pressed && { opacity: 0.7 },
      ]}
    >
      <IconBubble icon={meta.icon as IconName} color={meta.color} size={40} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>{txn.description}</T>
        <T variant="caption" numberOfLines={1} style={{ marginTop: 2 }}>{subtitle}</T>
      </View>
      <Money cents={txn.amount} sign color={amountColor} />
    </Pressable>
  );
}
