import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Banner, Button, Chip, Input, MoneyInput, Segmented, Sheet, T } from './ui';
import { api } from '@/lib/api';
import { useApiMutation, useCategories } from '@/lib/queries';
import { BUDGET_PERIODS, categoryMeta, centsToInput, defaultAnchor, parseMoney, periodMeta, todayIso } from '@/lib/format';
import type { Budget, BudgetKind, BudgetPeriod } from '@/lib/types';
import { budgetEmojis, colors, radius, space, swatches } from '@/theme';

/** Income and transfers aren't spending, so they can't be budgeted. */
const NON_SPENDING = new Set(['Income', 'Transfer']);
const INCOME_ICON = '💵';
const INCOME_COLOR = '#059669';

export function BudgetFormSheet({
  visible,
  onClose,
  budget,
  initialKind = 'expense',
}: {
  visible: boolean;
  onClose: () => void;
  budget?: Budget;
  /** Which kind a new budget starts as. */
  initialKind?: BudgetKind;
}) {
  const allCategories = useCategories().data?.categories ?? [];
  const spending = allCategories.filter((c) => !NON_SPENDING.has(c));
  const [kind, setKind] = useState<BudgetKind>('expense');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState(budgetEmojis[0]);
  const [color, setColor] = useState(swatches[0]);
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState<BudgetPeriod>('monthly');
  const [anchor, setAnchor] = useState('');
  const [anchorTouched, setAnchorTouched] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const k = budget?.kind ?? initialKind;
    setKind(k);
    setName(budget?.name ?? '');
    setIcon(budget?.icon ?? (k === 'income' ? INCOME_ICON : budgetEmojis[0]));
    setColor(budget?.color ?? (k === 'income' ? INCOME_COLOR : swatches[0]));
    setAmount(budget ? centsToInput(budget.amount) : '');
    setPeriod(budget?.period ?? 'monthly');
    setAnchor(budget?.anchorDate ?? defaultAnchor('monthly'));
    setAnchorTouched(!!budget);
    setCategories(budget?.categories ?? []);
    setError(null);
  }, [visible, budget, initialKind]);

  const changePeriod = (p: BudgetPeriod) => {
    setPeriod(p);
    // Keep a start date the user typed; otherwise follow the period (Monday, 1st of the month, ...).
    if (!anchorTouched) setAnchor(defaultAnchor(p));
  };

  const changeKind = (k: BudgetKind) => {
    setKind(k);
    // Swap the default look along with the kind, unless the user already picked one.
    if (!budget && (icon === budgetEmojis[0] || icon === INCOME_ICON)) setIcon(k === 'income' ? INCOME_ICON : budgetEmojis[0]);
    if (!budget && (color === swatches[0] || color === INCOME_COLOR)) setColor(k === 'income' ? INCOME_COLOR : swatches[0]);
  };

  const toggle = (c: string) => setCategories((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  const mutation = useApiMutation(() => {
    const body = { name: name.trim(), kind, icon, color, amount: parseMoney(amount), period, anchorDate: anchor, categories: kind === 'income' ? [] : categories, today: todayIso() };
    return budget ? api(`/budgets/${budget.id}`, { method: 'PATCH', body }) : api('/budgets', { body });
  });

  const submit = async () => {
    setError(null);
    const cents = parseMoney(amount);
    if (!name.trim()) return setError('Give your budget a name');
    if (cents === null || cents <= 0) return setError(kind === 'income' ? 'Enter how much you expect to earn each period' : 'Enter how much you want to spend each period');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return setError('Start date must look like 2026-12-01');
    try {
      await mutation.mutateAsync();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const noun = periodMeta(period).noun;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={budget ? (kind === 'income' ? 'Edit expected income' : 'Edit budget') : kind === 'income' ? 'Expected income' : 'New budget'}
      subtitle={
        budget
          ? undefined
          : kind === 'income'
            ? 'How much you expect to earn each period. Budgets compare it with your spending limits so you know they are covered.'
            : 'Set a spending limit that resets every week, month or year, and see how you are tracking.'
      }
      footer={<Button title={budget ? 'Save changes' : 'Create budget'} onPress={submit} loading={mutation.isPending} size="lg" full />}
    >
      {error && <Banner tone="danger" title={error} />}

      <View style={{ marginBottom: space.lg }}>
        <Segmented
          value={kind}
          onChange={changeKind}
          options={[
            { value: 'expense', label: 'Spending limit' },
            { value: 'income', label: 'Expected income' },
          ]}
        />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.lg }}>
        <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: `${color}22`, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 32 }}>{icon}</Text>
        </View>
        <Input label="Name" value={name} onChangeText={setName} placeholder={kind === 'income' ? 'e.g. Paycheques' : 'e.g. Groceries'} style={{ flex: 1, marginBottom: 0 }} autoFocus={!budget} />
      </View>

      <MoneyInput label={kind === 'income' ? `Expected per ${noun}` : `Amount per ${noun}`} value={amount} onChangeText={setAmount} />

      <T variant="label" style={{ marginBottom: 8 }}>Repeats</T>
      <View style={{ marginBottom: space.lg }}>
        <Segmented value={period} onChange={changePeriod} options={BUDGET_PERIODS.map((p) => ({ value: p.value, label: p.short }))} />
      </View>
      <Input
        label="Periods start on"
        value={anchor}
        onChangeText={(v) => {
          setAnchor(v);
          setAnchorTouched(true);
        }}
        placeholder="YYYY-MM-DD"
        autoCapitalize="none"
        hint={
          period === 'weekly' || period === 'biweekly'
            ? `Each period starts on this weekday and lasts ${period === 'weekly' ? 'a week' : '2 weeks'}. Line it up with payday if you like.`
            : `Each period starts on this day and lasts a ${noun}. The 31st means the last day of shorter months.`
        }
      />

      {kind === 'income' ? (
        <T variant="caption" style={{ marginBottom: space.xl }}>
          Counts everything categorized as Income: pay, interest, dividends. Transfers between your own accounts are never income.
        </T>
      ) : (
        <>
          <T variant="label" style={{ marginBottom: 8 }}>Counts spending in</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm }}>
            <Chip label="All spending" icon="apps-outline" selected={categories.length === 0} onPress={() => setCategories([])} />
            {spending.map((c) => {
              const m = categoryMeta(c);
              return <Chip key={c} label={c} icon={m.icon} color={m.color} selected={categories.includes(c)} onPress={() => toggle(c)} />;
            })}
          </View>
          <T variant="caption" style={{ marginBottom: space.xl }}>
            {categories.length === 0 ? 'Everything except income and transfers between your accounts.' : `${categories.length} categor${categories.length === 1 ? 'y' : 'ies'} selected.`} Refunds
            are taken off the purchase they reverse.
          </T>
        </>
      )}

      <T variant="label" style={{ marginBottom: 8 }}>Icon</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: space.lg }}>
        {budgetEmojis.map((e) => (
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
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {swatches.map((c) => (
          <Pressable key={c} onPress={() => setColor(c)} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c, borderWidth: 3, borderColor: c === color ? colors.text : 'transparent' }} />
        ))}
      </View>
    </Sheet>
  );
}
