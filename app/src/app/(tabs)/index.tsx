import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { openDetail } from '@/lib/navigation';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  Banner,
  Button,
  Card,
  Divider,
  ErrorView,
  IconButton,
  Loading,
  ProgressBar,
  Screen,
  SectionTitle,
  T,
  useResponsive,
  type IconName,
} from '@/components/ui';
import { CashflowBars, Donut, Legend } from '@/components/charts';
import { TransactionRow } from '@/components/TransactionRow';
import { TransactionSheet } from '@/components/TransactionSheet';
import { AccountFormSheet } from '@/components/AccountFormSheet';
import { MoveMoneySheet } from '@/components/MoveMoneySheet';
import { useAuth } from '@/lib/auth';
import { useAccounts, useBuckets, useCashflow, useMe, useTransactions } from '@/lib/queries';
import { accountColor, accountTypeMeta, isLiability, money, monthLabel } from '@/lib/format';
import type { Transaction } from '@/lib/types';
import { colors, font, gradients, radius, space } from '@/theme';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const { user } = useAuth();
  const { isWide } = useResponsive();
  const me = useMe();
  const accounts = useAccounts();
  const buckets = useBuckets();
  const cashflow = useCashflow(6);
  const recent = useTransactions({ limit: 6 });
  const [selected, setSelected] = useState<Transaction | undefined>();
  const [adding, setAdding] = useState(false);
  const [addingAccount, setAddingAccount] = useState(false);
  const [moving, setMoving] = useState(false);

  const refetchAll = () => {
    me.refetch();
    accounts.refetch();
    buckets.refetch();
    cashflow.refetch();
    recent.refetch();
  };

  const first = user?.name.split(' ')[0] ?? '';

  if (accounts.isLoading || buckets.isLoading) return <Screen title={`${greeting()}, ${first}`}><Loading /></Screen>;
  if (accounts.error || !accounts.data || !buckets.data) {
    return <Screen title="Home"><ErrorView error={accounts.error ?? buckets.error} onRetry={refetchAll} /></Screen>;
  }

  const { totals } = accounts.data;
  const list = accounts.data.accounts;
  const b = buckets.data;
  const cf = cashflow.data;
  const thisMonth = cf?.months[cf.months.length - 1];
  const invites = me.data?.incomingInvites ?? [];
  const short = list.filter((a) => a.shortfall > 0);

  return (
    <Screen
      title={`${greeting()}, ${first}`}
      subtitle={new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
      onRefresh={refetchAll}
      refreshing={accounts.isRefetching}
      actions={
        !isWide && (
          <>
            <IconButton icon="cloud-upload-outline" onPress={() => router.push('/import')} label="Import" bg={colors.surface} />
            <IconButton icon="people-outline" onPress={() => router.push('/settings')} label="Household" bg={colors.surface} />
          </>
        )
      }
    >
      {invites.map((inv) => (
        <Banner
          key={inv.id}
          tone="primary"
          icon="people-outline"
          title={`${inv.inviterName} invited you to manage money together`}
          message={`Join “${inv.householdName}” to share accounts and buckets.`}
          action={<Button title="Review" size="sm" onPress={() => router.push('/settings')} />}
        />
      ))}
      {short.length > 0 && (
        <Banner
          tone="danger"
          title={`Buckets need attention: ${short.map((a) => a.name).join(', ')} ${short.length > 1 ? 'are' : 'is'} short`}
          message="Your buckets count on more money than these accounts hold."
          action={<Button title="Resolve" size="sm" variant="secondary" onPress={() => router.navigate('/buckets')} />}
        />
      )}

      {list.length === 0 ? (
        <Onboarding onAddAccount={() => setAddingAccount(true)} />
      ) : (
        <>
          {/* Hero */}
          <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: radius.xl, padding: isWide ? space.xxl : space.xl, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', right: -40, top: -60, width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,255,255,0.08)' }} />
            <View style={{ position: 'absolute', right: 60, bottom: -90, width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,255,255,0.06)' }} />
            <View style={{ flexDirection: isWide ? 'row' : 'column', justifyContent: 'space-between', gap: space.xl }}>
              <View>
                <T variant="overline" color="rgba(255,255,255,0.75)">Net worth</T>
                <T variant="display" color="#fff" style={[{ fontSize: isWide ? 44 : 36, marginTop: 4 }, font.numeric]}>{money(totals.netWorth)}</T>
                <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.md }}>
                  <HeroStat label="Assets" value={money(totals.assets)} />
                  <HeroStat label="Debts" value={money(Math.abs(totals.liabilities))} />
                </View>
              </View>
              {thisMonth && (
                <View style={{ backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: radius.lg, padding: space.lg, minWidth: isWide ? 260 : undefined }}>
                  <T variant="overline" color="rgba(255,255,255,0.75)">{monthLabel(thisMonth.month, true)}</T>
                  <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.sm }}>
                    <HeroStat label="Money in" value={money(thisMonth.income, { whole: true })} icon="arrow-down" />
                    <HeroStat label="Money out" value={money(thisMonth.expenses, { whole: true })} icon="arrow-up" />
                  </View>
                  <T variant="caption" color="rgba(255,255,255,0.8)" style={{ marginTop: space.sm }}>
                    {thisMonth.net >= 0 ? `You're ${money(thisMonth.net, { whole: true })} ahead this month` : `You're ${money(-thisMonth.net, { whole: true })} behind this month`}
                  </T>
                </View>
              )}
            </View>
          </LinearGradient>

          {/* Quick actions */}
          <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.lg, flexWrap: 'wrap' }}>
            <QuickAction icon="swap-horizontal" label="Move money" color={colors.primary} onPress={() => (b.buckets.length ? setMoving(true) : router.navigate('/buckets'))} />
            <QuickAction icon="cloud-upload-outline" label="Import CSV" color="#0EA5E9" onPress={() => router.push('/import')} />
            <QuickAction icon="add-circle-outline" label="Transaction" color="#10B981" onPress={() => setAdding(true)} />
            <QuickAction icon="wallet-outline" label="Account" color="#F59E0B" onPress={() => setAddingAccount(true)} />
          </View>

          <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg, marginTop: space.sm }}>
            {/* Buckets */}
            <View style={{ flex: 1 }}>
              <SectionTitle title="Buckets" action={<LinkText label="See all" onPress={() => router.navigate('/buckets')} />} />
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
                  <Donut size={112} thickness={14} segments={[...b.buckets.map((x) => ({ value: x.balance, color: x.color })), { value: b.totals.unassigned, color: '#CBD5E1' }]}>
                    <T variant="caption" style={{ fontSize: 11 }}>assigned</T>
                    <T variant="bodyStrong">{b.totals.fundable > 0 ? Math.round((b.totals.allocated / b.totals.fundable) * 100) : 0}%</T>
                  </Donut>
                  <View style={{ flex: 1, gap: space.sm }}>
                    <View>
                      <T variant="caption">In buckets</T>
                      <T variant="h2" style={font.numeric}>{money(b.totals.allocated)}</T>
                    </View>
                    <View>
                      <T variant="caption">Unassigned</T>
                      <T variant="bodyStrong" style={font.numeric}>{money(b.totals.unassigned)}</T>
                    </View>
                  </View>
                </View>
                {b.buckets.length === 0 ? (
                  <Button title="Create your first bucket" variant="secondary" icon="add" onPress={() => router.navigate('/buckets')} style={{ marginTop: space.lg }} />
                ) : (
                  <View style={{ marginTop: space.lg, gap: space.md }}>
                    {b.buckets.slice(0, 4).map((x) => (
                      <Pressable key={x.id} onPress={() => openDetail(`/buckets/${x.id}`)} style={{ gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text style={{ fontSize: 16 }}>{x.icon}</Text>
                          <T variant="bodyStrong" style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>{x.name}</T>
                          <T variant="bodyStrong" style={[{ fontSize: 14 }, font.numeric]}>{money(x.balance, { whole: true })}</T>
                          {x.targetAmount ? <T variant="caption" style={{ fontSize: 12 }}>/ {money(x.targetAmount, { whole: true, compact: true })}</T> : null}
                        </View>
                        {x.targetAmount ? <ProgressBar value={x.balance / x.targetAmount} color={x.color} height={6} /> : null}
                      </Pressable>
                    ))}
                  </View>
                )}
              </Card>
            </View>

            {/* Cashflow */}
            <View style={{ flex: 1 }}>
              <SectionTitle title="Cashflow" action={<LinkText label="Details" onPress={() => router.navigate('/cashflow')} />} />
              <Card>
                {cf ? (
                  <>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: space.lg, flexWrap: 'wrap', gap: space.sm }}>
                      <View>
                        <T variant="caption">Avg. monthly net</T>
                        <T variant="h2" color={cf.averages.net >= 0 ? colors.success : colors.danger} style={font.numeric}>{money(cf.averages.net, { sign: true, whole: true })}</T>
                      </View>
                      <Legend items={[{ label: 'In', color: colors.success }, { label: 'Out', color: '#FB7185' }]} />
                    </View>
                    <CashflowBars months={cf.months} height={120} onSelect={() => router.navigate('/cashflow')} />
                  </>
                ) : (
                  <Loading />
                )}
              </Card>
            </View>
          </View>

          <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg, marginTop: space.sm }}>
            {/* Accounts */}
            <View style={{ flex: 1 }}>
              <SectionTitle title="Accounts" action={<LinkText label="Manage" onPress={() => router.navigate('/accounts')} />} />
              <Card padded={false}>
                {list.map((a, i) => {
                  const meta = accountTypeMeta(a.type);
                  return (
                    <View key={a.id}>
                      {i > 0 && <Divider style={{ marginLeft: 68 }} />}
                      <Pressable onPress={() => openDetail(`/accounts/${a.id}`)} style={({ hovered }: any) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, backgroundColor: hovered ? colors.surfaceAlt : undefined })}>
                        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: `${accountColor(a)}1A`, alignItems: 'center', justifyContent: 'center' }}>
                          <Ionicons name={meta.icon as IconName} size={20} color={accountColor(a)} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <T variant="bodyStrong" numberOfLines={1}>{a.name}</T>
                          <T variant="caption" numberOfLines={1}>{a.fundable ? `${money(a.unassigned, { whole: true })} unassigned` : meta.label}</T>
                        </View>
                        <T variant="bodyStrong" color={isLiability(a.type) && a.balance < 0 ? colors.danger : colors.text} style={font.numeric}>{money(a.balance)}</T>
                      </Pressable>
                    </View>
                  );
                })}
              </Card>
            </View>

            {/* Recent activity */}
            <View style={{ flex: 1 }}>
              <SectionTitle title="Recent activity" action={<LinkText label="See all" onPress={() => router.navigate('/activity')} />} />
              <Card padded={false} style={{ paddingHorizontal: space.lg }}>
                {(recent.data?.transactions ?? []).length === 0 ? (
                  <View style={{ padding: space.xl, alignItems: 'center', gap: space.md }}>
                    <T variant="caption" center>No transactions yet. Import a CSV from your bank to get started.</T>
                    <Button title="Import CSV" variant="secondary" icon="cloud-upload-outline" onPress={() => router.push('/import')} />
                  </View>
                ) : (
                  recent.data!.transactions.map((t, i) => (
                    <View key={t.id}>
                      {i > 0 && <Divider />}
                      <TransactionRow txn={t} onPress={() => setSelected(t)} />
                    </View>
                  ))
                )}
              </Card>
            </View>
          </View>
        </>
      )}

      <TransactionSheet visible={!!selected} onClose={() => setSelected(undefined)} txn={selected} />
      <TransactionSheet visible={adding} onClose={() => setAdding(false)} />
      <AccountFormSheet visible={addingAccount} onClose={() => setAddingAccount(false)} />
      {moving && <MoveMoneySheet visible onClose={() => setMoving(false)} data={b} from={null} />}
    </Screen>
  );
}

function HeroStat({ label, value, icon }: { label: string; value: string; icon?: IconName }) {
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {icon && <Ionicons name={icon} size={12} color="rgba(255,255,255,0.75)" />}
        <T variant="caption" color="rgba(255,255,255,0.75)">{label}</T>
      </View>
      <T variant="h3" color="#fff" style={[{ marginTop: 2 }, font.numeric]}>{value}</T>
    </View>
  );
}

function QuickAction({ icon, label, color, onPress }: { icon: IconName; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed, hovered }: any) => ({
        flex: 1,
        minWidth: 140,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        padding: space.md,
        borderWidth: 1,
        borderColor: hovered ? `${color}55` : colors.border,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: `${color}1A`, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={color} />
      </View>
      <T variant="bodyStrong" style={{ fontSize: 14 }}>{label}</T>
    </Pressable>
  );
}

function LinkText({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8}>
      <T variant="caption" color={colors.primary} style={{ fontWeight: font.semibold }}>{label}</T>
    </Pressable>
  );
}

function Onboarding({ onAddAccount }: { onAddAccount: () => void }) {
  const steps: { icon: IconName; title: string; text: string; action: string; onPress: () => void }[] = [
    { icon: 'wallet-outline', title: 'Add your accounts', text: 'Chequing, savings, credit cards. Enter the current balance.', action: 'Add account', onPress: onAddAccount },
    { icon: 'cloud-upload-outline', title: 'Import transactions', text: 'Upload a CSV export from your bank. We detect the columns for you.', action: 'Import CSV', onPress: () => router.push('/import') },
    { icon: 'albums-outline', title: 'Create buckets', text: 'Set money aside for goals across any of your accounts.', action: 'Open buckets', onPress: () => router.navigate('/buckets') },
    { icon: 'people-outline', title: 'Invite your partner', text: 'Manage shared money together in one household.', action: 'Invite', onPress: () => router.push('/settings') },
  ];
  return (
    <Card>
      <T variant="h2">Let's get you set up</T>
      <T variant="caption" style={{ marginTop: 4, marginBottom: space.lg }}>Four quick steps to see your whole financial picture.</T>
      {steps.map((s, i) => (
        <View key={s.title}>
          {i > 0 && <Divider />}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.lg, flexWrap: 'wrap' }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={s.icon} size={22} color={colors.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 180 }}>
              <T variant="bodyStrong">{i + 1}. {s.title}</T>
              <T variant="caption" style={{ marginTop: 2 }}>{s.text}</T>
            </View>
            <Button title={s.action} variant={i === 0 ? 'primary' : 'secondary'} size="sm" onPress={s.onPress} />
          </View>
        </View>
      ))}
    </Card>
  );
}
