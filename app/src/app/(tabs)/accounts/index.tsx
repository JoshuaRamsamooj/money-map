import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { openDetail } from '@/lib/navigation';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { AccountFormSheet } from '@/components/AccountFormSheet';
import { Badge, Button, Card, Divider, EmptyState, ErrorView, Grid, IconBubble, Loading, Money, Screen, StackedBar, T, useResponsive, type IconName } from '@/components/ui';
import { accountColor, accountTypeMeta, money } from '@/lib/format';
import { useAccounts, useMe } from '@/lib/queries';
import type { Account, AccountType, AccountsResponse, Member } from '@/lib/types';
import { colors, gradients, space } from '@/theme';

const GROUPS: { title: string; types: AccountType[] }[] = [
  { title: 'Chequing', types: ['chequing'] },
  { title: 'Savings', types: ['savings'] },
  { title: 'Investments', types: ['investment'] },
  { title: 'Cash', types: ['cash'] },
  { title: 'Credit cards', types: ['credit_card'] },
  { title: 'Loans', types: ['loan'] },
];

function ownerLabel(ownerUserId: string | null, members: Member[]) {
  if (!ownerUserId) return 'Joint';
  return members.find((m) => m.id === ownerUserId)?.name.split(' ')[0] ?? 'Member';
}

function AccountRow({ account, members, last }: { account: Account; members: Member[]; last: boolean }) {
  const meta = accountTypeMeta(account.type);
  const color = accountColor(account);
  const subtitle = [account.institution, ownerLabel(account.ownerUserId, members)].filter(Boolean).join(' · ');
  const liability = !!meta.liability;
  return (
    <>
      <Pressable
        onPress={() => openDetail(`/accounts/${account.id}`)}
        style={({ pressed, hovered }: any) => [{ paddingVertical: space.md, paddingHorizontal: space.sm, gap: space.sm, borderRadius: 12 }, hovered && { backgroundColor: colors.surfaceAlt }, pressed && { opacity: 0.75 }]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <IconBubble icon={meta.icon as IconName} color={color} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T variant="bodyStrong" numberOfLines={1}>{account.name}</T>
            <T variant="caption" numberOfLines={1} style={{ marginTop: 2 }}>{subtitle}</T>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Money cents={liability ? Math.abs(account.balance) : account.balance} color={liability && account.balance < 0 ? colors.danger : undefined} />
            {liability ? <T variant="caption" style={{ fontSize: 12 }}>{account.balance < 0 ? 'owed' : 'credit'}</T> : null}
            {account.shortfall > 0 && <Badge tone="danger" icon="alert-circle" label={`Short ${money(account.shortfall)}`} />}
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} />
        </View>
        {account.fundable && account.balance > 0 && (
          <View style={{ paddingLeft: 52, gap: 6 }}>
            <StackedBar
              height={6}
              segments={[
                { value: Math.min(account.allocated, Math.max(account.balance, 0)), color: colors.primary },
                { value: account.unassigned, color: colors.unassigned },
              ]}
            />
            <T variant="caption" style={{ fontSize: 12 }}>
              {money(account.allocated)} in buckets · {money(account.unassigned)} free
            </T>
          </View>
        )}
      </Pressable>
      {!last && <Divider style={{ marginLeft: 60 }} />}
    </>
  );
}

function Summary({ totals }: { totals: AccountsResponse['totals'] }) {
  const { isWide } = useResponsive();
  return (
    <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, padding: isWide ? space.xxl : space.xl, marginBottom: space.lg }}>
      <T variant="overline" color="rgba(255,255,255,0.75)">Net worth</T>
      <Money cents={totals.netWorth} variant="display" color="#fff" style={{ marginTop: 4 }} />
      <View style={{ flexDirection: 'row', gap: space.xxl, marginTop: space.lg, flexWrap: 'wrap' }}>
        <View>
          <T variant="caption" color="rgba(255,255,255,0.75)">Assets</T>
          <Money cents={totals.assets} variant="h3" color="#fff" />
        </View>
        <View>
          <T variant="caption" color="rgba(255,255,255,0.75)">Liabilities</T>
          <Money cents={Math.abs(totals.liabilities)} variant="h3" color="#fff" />
        </View>
      </View>
    </LinearGradient>
  );
}

export default function AccountsScreen() {
  const { data, error, isLoading, refetch, isRefetching } = useAccounts();
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const members = me.data?.household.members ?? [];

  const add = <Button title="Add account" icon="add" onPress={() => setAdding(true)} />;

  let body;
  if (isLoading) body = <Loading />;
  else if (error) body = <ErrorView error={error} onRetry={refetch} />;
  else if (!data?.accounts.length)
    body = (
      <Card>
        <EmptyState
          icon="wallet-outline"
          title="Add your first account"
          message="Add your chequing, savings, credit cards and investments. Then import a CSV from your bank to bring in transactions."
          action={
            <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button title="Add account" icon="add" onPress={() => setAdding(true)} />
              <Button title="Import CSV" icon="cloud-upload-outline" variant="secondary" onPress={() => router.push('/import')} />
            </View>
          }
        />
      </Card>
    );
  else {
    const groups = GROUPS.map((g) => ({ ...g, accounts: data.accounts.filter((a) => g.types.includes(a.type)) })).filter((g) => g.accounts.length);
    body = (
      <>
        <Summary totals={data.totals} />
        <Grid min={380}>
          {groups.map((g) => {
            const total = g.accounts.reduce((s, a) => s + a.balance, 0);
            const liability = g.types.some((t) => accountTypeMeta(t).liability);
            return (
              <Card key={g.title} style={{ paddingVertical: space.md }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.sm, marginBottom: space.xs }}>
                  <T variant="overline">{g.title}</T>
                  <Money cents={liability ? Math.abs(total) : total} variant="label" />
                </View>
                {g.accounts.map((a, i) => (
                  <AccountRow key={a.id} account={a} members={members} last={i === g.accounts.length - 1} />
                ))}
              </Card>
            );
          })}
        </Grid>
      </>
    );
  }

  return (
    <Screen title="Accounts" subtitle="Your real bank accounts, cards and investments" actions={data?.accounts.length ? add : undefined} onRefresh={refetch} refreshing={isRefetching}>
      {body}
      <AccountFormSheet visible={adding} onClose={() => setAdding(false)} />
    </Screen>
  );
}
