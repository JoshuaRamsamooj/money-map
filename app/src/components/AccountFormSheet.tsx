import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Banner, Button, Chip, Input, MoneyInput, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { ACCOUNT_TYPES, isLiability, parseMoney } from '@/lib/format';
import { useApiMutation, useMe } from '@/lib/queries';
import type { Account, AccountType } from '@/lib/types';
import { colors, space, swatches } from '@/theme';

export function AccountFormSheet({ visible, onClose, account }: { visible: boolean; onClose: () => void; account?: Account }) {
  const editing = !!account;
  const me = useMe();
  const members = me.data?.household.members ?? [];
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('chequing');
  const [institution, setInstitution] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const [color, setColor] = useState(swatches[6]);
  const [balance, setBalance] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setName(account?.name ?? '');
    setType(account?.type ?? 'chequing');
    setInstitution(account?.institution ?? '');
    setOwner(account?.ownerUserId ?? null);
    setColor(account?.color ?? swatches[6]);
    setBalance('');
  }, [visible, account]);

  const liability = isLiability(type);

  const save = useApiMutation(async () => {
    if (!name.trim()) throw new Error('Give the account a name');
    const body = { name: name.trim(), type, institution: institution.trim() || null, ownerUserId: owner, color };
    if (account) return api(`/accounts/${account.id}`, { method: 'PATCH', body });
    let cents = 0;
    if (balance.trim()) {
      const parsed = parseMoney(balance);
      if (parsed === null) throw new Error('Enter a valid balance');
      cents = liability ? -Math.abs(parsed) : parsed;
    }
    return api('/accounts', { body: { ...body, balance: cents } });
  });

  const submit = () => {
    setError(null);
    save.mutate(undefined, { onSuccess: onClose, onError: (e) => setError(e.message) });
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? 'Edit account' : 'Add an account'}
      subtitle={editing ? undefined : 'Add each real bank account, card or investment you want to track.'}
      footer={
        <View style={{ flexDirection: 'row', gap: space.md, justifyContent: 'flex-end' }}>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button title={editing ? 'Save changes' : 'Add account'} onPress={submit} loading={save.isPending} />
        </View>
      }
    >
      {error && <Banner tone="danger" title={error} />}
      <Input label="Account name" value={name} onChangeText={setName} placeholder="e.g. Everyday Chequing" />

      <T variant="label" style={{ marginBottom: space.sm }}>Type</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg }}>
        {ACCOUNT_TYPES.map((t) => (
          <Chip key={t.type} label={t.label} icon={t.icon} selected={type === t.type} onPress={() => setType(t.type)} />
        ))}
      </View>

      <Input label="Institution (optional)" value={institution} onChangeText={setInstitution} placeholder="e.g. Maple Bank" />

      {members.length > 0 && (
        <>
          <T variant="label" style={{ marginBottom: space.sm }}>Belongs to</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg }}>
            <Chip label="Joint" icon="people-outline" selected={owner === null} onPress={() => setOwner(null)} />
            {members.map((m) => (
              <Chip key={m.id} label={m.name.split(' ')[0]} icon="person-outline" selected={owner === m.id} onPress={() => setOwner(m.id)} />
            ))}
          </View>
        </>
      )}

      <T variant="label" style={{ marginBottom: space.sm }}>Color</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginBottom: space.lg }}>
        {swatches.map((c) => (
          <Pressable
            key={c}
            onPress={() => setColor(c)}
            accessibilityLabel={`Color ${c}`}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: c,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: color === c ? 3 : 0,
              borderColor: colors.surface,
              outlineColor: c,
              ...(color === c ? { shadowColor: c, shadowOpacity: 0.5, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } } : null),
            }}
          >
            {color === c && <Ionicons name="checkmark" size={16} color="#fff" />}
          </Pressable>
        ))}
      </View>

      {!editing && (
        <MoneyInput
          label={liability ? 'Amount owed' : 'Current balance'}
          value={balance}
          onChangeText={setBalance}
          hint={liability ? 'What you currently owe. You can update this any time.' : 'What your bank shows today. Imports will keep it up to date, and you can correct it any time.'}
        />
      )}
    </Sheet>
  );
}
