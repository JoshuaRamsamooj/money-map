import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Chip, IconBubble, Input, Money, MoneyInput, Segmented, Sheet, T, confirm, type IconName } from './ui';
import { api } from '@/lib/api';
import { categoryMeta, parseMoney, shortDate, todayIso } from '@/lib/format';
import { useAccounts, useApiMutation, useCategories } from '@/lib/queries';
import { RefundSection } from './RefundMatch';
import type { Transaction } from '@/lib/types';
import { colors, radius, space } from '@/theme';

function CategoryPicker({ value, onChange, categories, allowNone }: { value: string | null; onChange: (c: string | null) => void; categories: string[]; allowNone?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {allowNone && <Chip label="Auto" icon="sparkles-outline" selected={value === null} onPress={() => onChange(null)} />}
      {categories.map((c) => {
        const m = categoryMeta(c);
        return <Chip key={c} label={c} icon={m.icon} color={m.color} selected={value === c} onPress={() => onChange(c)} />;
      })}
    </View>
  );
}

export function TransactionSheet({
  visible,
  onClose,
  txn: txnProp,
  defaultAccountId,
}: {
  visible: boolean;
  onClose: () => void;
  txn?: Transaction;
  defaultAccountId?: string;
}) {
  // Keep showing the last transaction while the sheet animates closed.
  const lastTxn = useRef(txnProp);
  if (txnProp) lastTxn.current = txnProp;
  const txn = visible ? txnProp : lastTxn.current;
  const editing = !!txn;
  const categories = useCategories().data?.categories ?? [];
  const accounts = useAccounts().data?.accounts ?? [];
  const [category, setCategory] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [accountId, setAccountId] = useState<string | undefined>(undefined);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<'out' | 'in'>('out');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (txn) {
      setCategory(txn.category);
      setNotes(txn.notes ?? '');
    } else {
      setCategory(null);
      setNotes('');
      setDescription('');
      setAmount('');
      setDirection('out');
      setDate(todayIso());
      setAccountId(defaultAccountId);
    }
  }, [visible, txn, defaultAccountId]);

  useEffect(() => {
    if (visible && !txn && !accountId && accounts.length) setAccountId(defaultAccountId ?? accounts[0].id);
  }, [visible, txn, accountId, accounts, defaultAccountId]);

  const save = useApiMutation(async () => {
    if (txn) return api(`/transactions/${txn.id}`, { method: 'PATCH', body: { category, notes } });
    const cents = parseMoney(amount);
    if (!accountId) throw new Error('Choose an account');
    if (!description.trim()) throw new Error('Add a description');
    if (cents === null || cents === 0) throw new Error('Enter an amount');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must look like YYYY-MM-DD');
    return api('/transactions', {
      body: {
        accountId,
        description: description.trim(),
        amount: direction === 'out' ? -Math.abs(cents) : Math.abs(cents),
        date,
        category: category ?? undefined,
        notes: notes.trim() || undefined,
      },
    });
  });
  const remove = useApiMutation(async () => api(`/transactions/${txn!.id}`, { method: 'DELETE' }));

  const submit = () => {
    setError(null);
    save.mutate(undefined, { onSuccess: onClose, onError: (e) => setError(e.message) });
  };
  const del = () =>
    confirm('Delete transaction?', 'This removes it from the account balance and cashflow.', () =>
      remove.mutate(undefined, { onSuccess: onClose, onError: (e) => setError(e.message) }),
    );

  const meta = txn ? categoryMeta(category ?? txn.category) : null;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? 'Transaction' : 'Add transaction'}
      subtitle={editing ? undefined : 'For cash spending or anything your bank file missed.'}
      footer={
        <View style={{ flexDirection: 'row', gap: space.md }}>
          {editing && <Button title="Delete" variant="danger" icon="trash-outline" onPress={del} loading={remove.isPending} />}
          <View style={{ flex: 1 }} />
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button title={editing ? 'Save' : 'Add'} onPress={submit} loading={save.isPending} />
        </View>
      }
    >
      {error && <Banner tone="danger" title={error} />}
      {txn && meta ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surfaceAlt, borderRadius: radius.lg, padding: space.lg, marginBottom: space.xl }}>
            <IconBubble icon={meta.icon as IconName} color={meta.color} size={48} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="bodyStrong" numberOfLines={2}>{txn.description}</T>
              <T variant="caption" style={{ marginTop: 2 }}>
                {shortDate(txn.date)} · {txn.accountName}
                {txn.source !== 'manual' ? ` · via ${txn.source.toUpperCase()}` : ''}
              </T>
            </View>
            <Money cents={txn.amount} sign variant="h2" color={txn.amount > 0 ? colors.success : colors.text} />
          </View>

          <T variant="label" style={{ marginBottom: space.sm }}>Category</T>
          <CategoryPicker value={category} onChange={(c) => setCategory(c)} categories={categories} />

          <Input label="Notes" value={notes} onChangeText={setNotes} placeholder="Add a note" style={{ marginTop: space.xl, marginBottom: 0 }} />
          {/* Linking changes the category on the server, so close rather than risk saving a stale one. */}
          <RefundSection txn={txn} onChanged={onClose} />
        </>
      ) : (
        <>
          <T variant="label" style={{ marginBottom: space.sm }}>Account</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg }}>
            {accounts.map((a) => (
              <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />
            ))}
            {!accounts.length && <T variant="caption">Add an account first.</T>}
          </View>

          <View style={{ marginBottom: space.lg }}>
            <Segmented
              value={direction}
              onChange={setDirection}
              options={[
                { value: 'out', label: 'Money out' },
                { value: 'in', label: 'Money in' },
              ]}
            />
          </View>
          <MoneyInput label="Amount" value={amount} onChangeText={setAmount} />
          <Input label="Description" value={description} onChangeText={setDescription} placeholder="e.g. Farmers market" />
          <Input label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" autoCapitalize="none" />
          <Input label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="Add a note" />

          <T variant="label" style={{ marginBottom: space.sm }}>Category</T>
          <CategoryPicker value={category} onChange={setCategory} categories={categories} allowNone />
          <T variant="caption" style={{ marginTop: space.sm }}>Leave on Auto and we'll pick a category from the description.</T>
        </>
      )}
    </Sheet>
  );
}
