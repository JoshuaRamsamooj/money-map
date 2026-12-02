import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Banner, Button, Input, MoneyInput, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/queries';
import { centsToInput, money, parseMoney } from '@/lib/format';
import type { Bucket } from '@/lib/types';
import { bucketEmojis, colors, radius, space, swatches } from '@/theme';

export function BucketFormSheet({
  visible,
  onClose,
  bucket,
  unassigned = 0,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  bucket?: Bucket;
  unassigned?: number;
  onCreated?: () => void;
}) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('💰');
  const [color, setColor] = useState(swatches[0]);
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [initial, setInitial] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(bucket?.name ?? '');
    setIcon(bucket?.icon ?? '💰');
    setColor(bucket?.color ?? swatches[0]);
    setTarget(bucket?.targetAmount ? centsToInput(bucket.targetAmount) : '');
    setTargetDate(bucket?.targetDate ?? '');
    setInitial('');
    setError(null);
  }, [visible, bucket]);

  const initialCents = parseMoney(initial) ?? 0;
  const mutation = useApiMutation(() => {
    const body = {
      name,
      icon,
      color,
      targetAmount: target ? parseMoney(target) : null,
      targetDate: targetDate || null,
      ...(!bucket && initialCents > 0 ? { initialAmount: initialCents } : {}),
    };
    return bucket ? api(`/buckets/${bucket.id}`, { method: 'PATCH', body }) : api('/buckets', { body });
  });

  const submit = async () => {
    setError(null);
    if (!name.trim()) return setError('Give your bucket a name');
    if (target && parseMoney(target) === null) return setError('Target amount is not a valid number');
    if (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return setError('Target date must look like 2027-06-01');
    if (initialCents > unassigned) return setError(`Only ${money(unassigned)} is unassigned`);
    try {
      await mutation.mutateAsync();
      onClose();
      if (!bucket) onCreated?.();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={bucket ? 'Edit bucket' : 'New bucket'}
      subtitle={bucket ? undefined : 'A bucket sets money aside for a goal. The money stays in your real accounts.'}
      footer={<Button title={bucket ? 'Save changes' : 'Create bucket'} onPress={submit} loading={mutation.isPending} size="lg" full />}
    >
      {error && <Banner tone="danger" title={error} />}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.lg }}>
        <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: `${color}22`, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 32 }}>{icon}</Text>
        </View>
        <Input label="Name" value={name} onChangeText={setName} placeholder="e.g. New car" style={{ flex: 1, marginBottom: 0 }} autoFocus={!bucket} />
      </View>

      <T variant="label" style={{ marginBottom: 8 }}>Icon</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: space.lg }}>
        {bucketEmojis.map((e) => (
          <Pressable
            key={e}
            onPress={() => setIcon(e)}
            style={{ width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: e === icon ? color : colors.border, backgroundColor: e === icon ? `${color}14` : colors.surface }}
          >
            <Text style={{ fontSize: 20 }}>{e}</Text>
          </Pressable>
        ))}
      </View>

      <T variant="label" style={{ marginBottom: 8 }}>Color</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: space.xl }}>
        {swatches.map((c) => (
          <Pressable key={c} onPress={() => setColor(c)} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c, borderWidth: 3, borderColor: c === color ? colors.text : 'transparent' }} />
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
        <MoneyInput label="Target (optional)" value={target} onChangeText={setTarget} style={{ flex: 1, minWidth: 180 }} />
        <Input label="Target date (optional)" value={targetDate} onChangeText={setTargetDate} placeholder="YYYY-MM-DD" style={{ flex: 1, minWidth: 180 }} />
      </View>

      {!bucket && (
        <MoneyInput
          label="Start with (optional)"
          value={initial}
          onChangeText={setInitial}
          hint={`Moved from Unassigned (${money(unassigned)} available), split across your accounts automatically.`}
        />
      )}
    </Sheet>
  );
}
