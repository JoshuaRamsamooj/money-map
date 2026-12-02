import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { goBack, openDetail } from '@/lib/navigation';
import { Ionicons } from '@expo/vector-icons';
import { AccountFormSheet } from '@/components/AccountFormSheet';
import { Donut } from '@/components/charts';
import { TransactionRow } from '@/components/TransactionRow';
import { TransactionSheet } from '@/components/TransactionSheet';
import { Badge, Banner, Button, Card, Divider, EmptyState, ErrorView, IconBubble, Loading, Money, MoneyInput, Screen, SectionTitle, Sheet, T, confirm, useResponsive, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { accountColor, accountTypeMeta, centsToInput, money, parseMoney, shortDate } from '@/lib/format';
import { useAccount, useApiMutation, useMe, useTransactions } from '@/lib/queries';
import type { Account, Transaction } from '@/lib/types';
import { colors, radius, space } from '@/theme';

function BalanceSheet({ visible, onClose, account }: { visible: boolean; onClose: () => void; account: Account }) {
  const liability = !!accountTypeMeta(account.type).liability;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setValue(centsToInput(liability ? -account.balance : account.balance));
      setError(null);
    }
  }, [visible, account.balance, liability]);

  const save = useApiMutation(async () => {
    const cents = parseMoney(value);
    if (cents === null) throw new Error('Enter a valid amount');
    return api(`/accounts/${account.id}/balance`, { body: { balance: liability ? -cents : cents } });
  });

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Update balance"
      subtitle="Match what your bank shows. We adjust the starting balance, so your transactions stay as they are."
      footer={
        <View style={{ flexDirection: 'row', gap: space.md, justifyContent: 'flex-end' }}>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button title="Save balance" loading={save.isPending} onPress={() => save.mutate(undefined, { onSuccess: onClose, onError: (e) => setError(e.message) })} />
        </View>
      }
    >
      {error && <Banner tone="danger" title={error} />}
      <MoneyInput label={liability ? 'Amount owed' : 'Current balance'} value={value} onChangeText={setValue} autoFocus />
    </Sheet>
  );
}

function Stat({ label, cents, color }: { label: string; cents: number; color?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 110 }}>
      <T variant="caption">{label}</T>
      <Money cents={cents} variant="h3" color={color} style={{ marginTop: 2 }} />
    </View>
  );
}

export default function AccountDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isWide } = useResponsive();
  const { data, error, isLoading, refetch, isRefetching } = useAccount(id);
  const txns = useTransactions({ accountId: id, limit: 50 });
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Transaction | undefined>();
  const del = useApiMutation(async () => api(`/accounts/${id}`, { method: 'DELETE' }));

  if (isLoading) return <Screen title="Account" back><Loading /></Screen>;
  if (error || !data) return <Screen title="Account" back><ErrorView error={error} onRetry={refetch} /></Screen>;

  const { account, claims } = data;
  const meta = accountTypeMeta(account.type);
  const liability = !!meta.liability;
  const color = accountColor(account);
  const owner = account.ownerUserId ? (me.data?.household.members.find((m) => m.id === account.ownerUserId)?.name ?? 'Member') : 'Joint';

  const onDelete = () =>
    confirm(`Delete ${account.name}?`, 'This permanently removes the account, its transactions and import history. Any bucket money held here goes back to Unassigned.', () =>
      del.mutate(undefined, { onSuccess: goBack }),
    );

  const header = (
    <Card style={{ marginBottom: space.lg }}>
      <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.xl, alignItems: isWide ? 'center' : 'stretch' }}>
        <View style={{ flex: 1, flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
          <IconBubble icon={meta.icon as IconName} color={color} size={56} />
          <View style={{ flex: 1 }}>
            <T variant="caption">{liability ? (account.balance < 0 ? 'Amount owed' : 'Credit balance') : 'Current balance'}</T>
            <Money cents={liability ? Math.abs(account.balance) : account.balance} variant="display" color={liability && account.balance < 0 ? colors.danger : colors.text} />
            <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
              <Badge label={meta.label} tone="primary" />
              <Badge label={owner} icon={account.ownerUserId ? 'person' : 'people'} />
              {account.institution ? <Badge label={account.institution} icon="business" /> : null}
            </View>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Button title="Update balance" icon="create-outline" variant="secondary" size="sm" onPress={() => setUpdating(true)} />
          <Button title="Import CSV" icon="cloud-upload-outline" variant="secondary" size="sm" onPress={() => router.push({ pathname: '/import', params: { accountId: account.id } })} />
        </View>
      </View>
      <T variant="caption" style={{ marginTop: space.lg }}>
        {account.transactionCount} transactions{account.lastTransactionDate ? ` · last on ${shortDate(account.lastTransactionDate)}` : ''}
      </T>
    </Card>
  );

  const capacity = Math.max(account.balance, 0);
  const split = account.fundable ? (
    <Card style={{ marginBottom: space.lg }}>
      <T variant="h3">How this account's money is split</T>
      <T variant="caption" style={{ marginTop: 2, marginBottom: space.lg }}>Buckets claim part of this balance. The rest is free to assign.</T>
      {account.shortfall > 0 && (
        <Banner
          tone="danger"
          title={`Buckets claim ${money(account.shortfall)} more than this account holds`}
          message="Spending lowered the balance below what your buckets have set aside here. Reduce those buckets or cover the gap from another account."
          action={<Button title="Resolve" size="sm" variant="secondary" onPress={() => router.push('/buckets')} />}
        />
      )}
      <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.xl, alignItems: 'center' }}>
        <Donut size={170} segments={[...claims.map((c) => ({ value: c.amount, color: c.color })), { value: account.unassigned, color: colors.unassigned }]}>
          <T variant="caption">In buckets</T>
          <T variant="h3">{capacity > 0 ? `${Math.round((Math.min(account.allocated, capacity) / capacity) * 100)}%` : '–'}</T>
        </Donut>
        <View style={{ flex: 1, alignSelf: 'stretch' }}>
          {claims.map((c) => (
            <View key={c.bucketId}>
              <Pressable
                onPress={() => openDetail(`/buckets/${c.bucketId}`)}
                style={({ hovered, pressed }: any) => [
                  { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.sm, borderRadius: radius.md },
                  hovered && { backgroundColor: colors.surfaceAlt },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <IconBubble emoji={c.icon} color={c.color} size={36} />
                <T variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>{c.name}</T>
                <Money cents={c.amount} />
                <Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />
              </Pressable>
              <Divider />
            </View>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.sm }}>
            <IconBubble icon="ellipse-outline" color={colors.unassigned} size={36} />
            <View style={{ flex: 1 }}>
              <T variant="bodyStrong">Unassigned</T>
              <T variant="caption">Free to move into a bucket</T>
            </View>
            <Money cents={account.unassigned} color={colors.textMuted} />
            <View style={{ width: 16 }} />
          </View>
          {!claims.length && <Button title="Put money in a bucket" icon="albums-outline" variant="ghost" size="sm" onPress={() => router.push('/buckets')} style={{ alignSelf: 'flex-start' }} />}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.lg, flexWrap: 'wrap' }}>
        <Stat label="Balance" cents={account.balance} />
        <Stat label="In buckets" cents={account.allocated} color={colors.primary} />
        <Stat label="Unassigned" cents={account.unassigned} color={colors.textMuted} />
      </View>
    </Card>
  ) : (
    <Banner
      tone="primary"
      icon="information-circle-outline"
      title={liability ? "Debt accounts don't fund buckets" : "This account doesn't fund buckets"}
      message={liability ? 'Buckets set aside money you actually have, so only chequing, savings, cash and investment accounts can fund them.' : undefined}
    />
  );

  const list = txns.data?.transactions ?? [];

  return (
    <Screen
      title={account.name}
      subtitle={[meta.label, account.institution].filter(Boolean).join(' · ')}
      back
      onRefresh={() => {
        refetch();
        txns.refetch();
      }}
      refreshing={isRefetching}
      actions={
        <>
          <Button title="Edit" icon="pencil" variant="secondary" size="sm" onPress={() => setEditing(true)} />
          <Button title="Delete" icon="trash-outline" variant="danger" size="sm" onPress={onDelete} loading={del.isPending} />
        </>
      }
    >
      {header}
      {split}

      <SectionTitle title="Recent transactions" action={<Button title="Add" icon="add" variant="ghost" size="sm" onPress={() => setAdding(true)} />} />
      <Card style={{ paddingVertical: space.sm }}>
        {txns.isLoading ? (
          <Loading />
        ) : list.length ? (
          list.map((t, i) => (
            <View key={t.id}>
              {i > 0 && <Divider style={{ marginLeft: 52 }} />}
              <TransactionRow txn={t} showAccount={false} onPress={() => setSelected(t)} />
            </View>
          ))
        ) : (
          <EmptyState
            icon="receipt-outline"
            title="No transactions yet"
            message="Import a CSV export from your bank, or add one by hand."
            action={<Button title="Import CSV" icon="cloud-upload-outline" onPress={() => router.push({ pathname: '/import', params: { accountId: account.id } })} />}
          />
        )}
        {txns.data?.hasMore && <Button title="See all in Activity" variant="ghost" size="sm" onPress={() => router.push('/activity')} style={{ alignSelf: 'center', marginTop: space.sm }} />}
      </Card>

      <AccountFormSheet visible={editing} onClose={() => setEditing(false)} account={account} />
      <BalanceSheet visible={updating} onClose={() => setUpdating(false)} account={account} />
      <TransactionSheet visible={adding} onClose={() => setAdding(false)} defaultAccountId={account.id} />
      <TransactionSheet visible={!!selected} onClose={() => setSelected(undefined)} txn={selected} />
    </Screen>
  );
}
