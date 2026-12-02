import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { TransactionRow } from '@/components/TransactionRow';
import { TransactionSheet } from '@/components/TransactionSheet';
import { Button, Card, Chip, Divider, EmptyState, ErrorView, IconButton, Input, Loading, Money, Screen, T, useResponsive } from '@/components/ui';
import { categoryMeta, dayHeading, money, monthLabel } from '@/lib/format';
import { useAccounts, useCategories, useTransactions } from '@/lib/queries';
import type { Transaction } from '@/lib/types';
import { colors, radius, space } from '@/theme';

const PAGE = 50;

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }} style={{ marginBottom: space.md, flexGrow: 0 }}>
      {children}
    </ScrollView>
  );
}

export default function ActivityScreen() {
  const { isWide } = useResponsive();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [accountId, setAccountId] = useState<string | undefined>();
  const [category, setCategory] = useState<string | undefined>();
  const [month, setMonth] = useState<string | undefined>();
  const [direction, setDirection] = useState<'in' | 'out' | undefined>();
  const [limit, setLimit] = useState(PAGE);

  // Deep link from Cashflow: /activity?category=Dining&month=2026-11&direction=out&t=...
  // Apply it as the complete filter set so the list matches the number that was tapped.
  const params = useLocalSearchParams<{ category?: string; month?: string; direction?: string; t?: string }>();
  useEffect(() => {
    if (!params.t) return;
    setSearch('');
    setAccountId(undefined);
    setCategory(params.category || undefined);
    setMonth(params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : undefined);
    setDirection(params.direction === 'in' || params.direction === 'out' ? params.direction : undefined);
  }, [params.t, params.category, params.month, params.direction]);

  // Clears the whole drill-down (the bar shows category, month and direction together).
  const clearPeriod = () => {
    setCategory(undefined);
    setMonth(undefined);
    setDirection(undefined);
    router.setParams({ month: undefined, direction: undefined, category: undefined, t: undefined });
  };
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Transaction | undefined>();

  // Reset paging whenever the filters change.
  useEffect(() => setLimit(PAGE), [q, accountId, category, month, direction]);

  const accounts = useAccounts().data?.accounts ?? [];
  const categories = useCategories().data?.categories ?? [];
  const query = useTransactions({ q, accountId, category, month, direction, limit });
  const { error, isFetching, refetch, isRefetching } = query;
  // Keep the previous page on screen while the next one (or a new filter) loads.
  const last = useRef(query.data);
  if (query.data) last.current = query.data;
  const data = query.data ?? last.current;
  const isLoading = query.isLoading && !data;

  const groups = useMemo(() => {
    const out: { date: string; items: Transaction[]; net: number }[] = [];
    for (const t of data?.transactions ?? []) {
      let g = out[out.length - 1];
      if (!g || g.date !== t.date) out.push((g = { date: t.date, items: [], net: 0 }));
      g.items.push(t);
      if (t.category !== 'Transfer') g.net += t.amount;
    }
    return out;
  }, [data]);

  const filtered = !!(q || accountId || category || month || direction);

  let body;
  if (isLoading) body = <Loading />;
  else if (error) body = <ErrorView error={error} onRetry={refetch} />;
  else if (!groups.length)
    body = (
      <Card>
        {filtered ? (
          <EmptyState
            icon="search-outline"
            title="No matching transactions"
            message="Try a different search or clear the filters."
            action={
              <Button
                title="Clear filters"
                variant="secondary"
                onPress={() => {
                  setSearch('');
                  setAccountId(undefined);
                  setCategory(undefined);
                  clearPeriod();
                }}
              />
            }
          />
        ) : (
          <EmptyState
            icon="receipt-outline"
            title="No transactions yet"
            message="Import a CSV export from your bank to bring in your history, or add a transaction by hand."
            action={
              <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button title="Import CSV" icon="cloud-upload-outline" onPress={() => router.push('/import')} />
                <Button title="Add manually" icon="add" variant="secondary" onPress={() => setAdding(true)} />
              </View>
            }
          />
        )}
      </Card>
    );
  else
    body = (
      <>
        {groups.map((g) => (
          <View key={g.date} style={{ marginBottom: space.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm, paddingHorizontal: space.xs }}>
              <T variant="label">{dayHeading(g.date)}</T>
              {g.net !== 0 && <Money cents={g.net} sign variant="caption" color={g.net > 0 ? colors.success : colors.textMuted} />}
            </View>
            <Card style={{ paddingVertical: space.xs }}>
              {g.items.map((t, i) => (
                <View key={t.id}>
                  {i > 0 && <Divider style={{ marginLeft: 52 }} />}
                  <TransactionRow txn={t} onPress={() => setSelected(t)} showAccount={!accountId} />
                </View>
              ))}
            </Card>
          </View>
        ))}
        {data?.hasMore && (
          <Button title="Load more" variant="secondary" icon="chevron-down" loading={isFetching} onPress={() => setLimit((l) => l + PAGE)} style={{ alignSelf: 'center' }} />
        )}
      </>
    );

  return (
    <Screen
      title="Activity"
      subtitle="Every transaction across your household"
      back={!!(month || direction)}
      onRefresh={refetch}
      refreshing={isRefetching}
      actions={
        <>
          {isWide && <Button title="Import" icon="cloud-upload-outline" variant="secondary" onPress={() => router.push('/import')} />}
          <Button title="Add" icon="add" onPress={() => setAdding(true)} />
        </>
      }
    >
      <Input value={search} onChangeText={setSearch} placeholder="Search transactions" autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" style={{ marginBottom: space.md }} />
      {accounts.length > 1 && (
        <ChipRow>
          <Chip label="All accounts" icon="layers-outline" selected={!accountId} onPress={() => setAccountId(undefined)} />
          {accounts.map((a) => (
            <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(accountId === a.id ? undefined : a.id)} />
          ))}
        </ChipRow>
      )}
      <ChipRow>
        <Chip label="All categories" icon="apps-outline" selected={!category} onPress={() => setCategory(undefined)} />
        {categories.map((c) => {
          const m = categoryMeta(c);
          return <Chip key={c} label={c} icon={m.icon} color={m.color} selected={category === c} onPress={() => setCategory(category === c ? undefined : c)} />;
        })}
      </ChipRow>
      <View style={{ height: space.sm }} />
      {(month || direction) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.primarySoft, borderRadius: radius.lg, paddingVertical: space.sm, paddingLeft: space.lg, paddingRight: space.sm, marginBottom: space.lg }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T variant="bodyStrong" numberOfLines={1}>
              {[category ?? 'All categories', month ? monthLabel(month, true) : null, direction === 'out' ? 'Money out' : direction === 'in' ? 'Money in' : null].filter(Boolean).join(' · ')}
            </T>
            {data && !data.hasMore && (
              <T variant="caption">
                {data.transactions.length} transaction{data.transactions.length === 1 ? '' : 's'} · {money(Math.abs(data.transactions.reduce((sum, t) => sum + t.amount, 0)))}
              </T>
            )}
          </View>
          <IconButton icon="close" onPress={clearPeriod} label="Clear filter" />
        </View>
      )}
      {body}
      <TransactionSheet visible={adding} onClose={() => setAdding(false)} defaultAccountId={accountId} />
      <TransactionSheet visible={!!selected} onClose={() => setSelected(undefined)} txn={selected} />
    </Screen>
  );
}
