import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  Divider,
  ErrorView,
  IconButton,
  Input,
  Loading,
  Screen,
  T,
  confirm,
  notify,
  useResponsive,
  type IconName,
} from '@/components/ui';
import { API_URL, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { relativeTime } from '@/lib/format';
import { useApiMutation, useMe } from '@/lib/queries';
import { colors, gradients, radius, space } from '@/theme';

const AVATAR_COLORS = [colors.primary, colors.accent, '#0EA5E9', '#10B981', '#F59E0B'];

function Section({ title, icon, description, children }: { title: string; icon: IconName; description?: string; children: ReactNode }) {
  return (
    <Card style={{ marginBottom: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: description ? 4 : space.lg }}>
        <Ionicons name={icon} size={18} color={colors.primary} />
        <T variant="h3">{title}</T>
      </View>
      {description ? <T variant="caption" style={{ marginBottom: space.lg }}>{description}</T> : null}
      {children}
    </Card>
  );
}

/** Text value with an inline edit mode. */
function EditableField({ label, value, onSave, saving }: { label: string; value: string; onSave: (v: string) => Promise<unknown>; saving: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  if (!editing) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm }}>
        <View style={{ flex: 1 }}>
          <T variant="label">{label}</T>
          <T variant="bodyStrong" style={{ marginTop: 2 }}>{value}</T>
        </View>
        <IconButton icon="create-outline" color={colors.primary} onPress={() => setEditing(true)} label={`Edit ${label}`} size={20} />
      </View>
    );
  }
  const save = async () => {
    try {
      await onSave(draft.trim());
      setEditing(false);
    } catch (e) {
      notify("Couldn't save", (e as Error).message);
    }
  };

  return (
    <View style={{ paddingTop: space.sm }}>
      <Input label={label} value={draft} onChangeText={setDraft} autoFocus onSubmitEditing={save} returnKeyType="done" style={{ marginBottom: space.sm }} />
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.sm }}>
        <Button title="Save" size="sm" onPress={save} loading={saving} disabled={!draft.trim()} />
        <Button title="Cancel" size="sm" variant="secondary" onPress={() => { setDraft(value); setEditing(false); }} />
      </View>
    </View>
  );
}

export default function SettingsScreen() {
  const { isWide } = useResponsive();
  const { signOut } = useAuth();
  const me = useMe();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);

  const updateName = useApiMutation((name: string) => api('/me', { method: 'PATCH', body: { name } }));
  const updateHousehold = useApiMutation((name: string) => api('/household', { method: 'PATCH', body: { name } }));
  const sendInvite = useApiMutation((email: string) => api('/household/invites', { body: { email } }));
  const cancelInvite = useApiMutation((id: string) => api(`/household/invites/${id}`, { method: 'DELETE' }));
  const acceptInvite = useApiMutation((id: string) => api(`/invites/${id}/accept`, { method: 'POST' }));
  const declineInvite = useApiMutation((id: string) => api(`/invites/${id}/decline`, { method: 'POST' }));
  const leave = useApiMutation(() => api('/household/leave', { method: 'POST' }));
  const changePassword = useApiMutation(() => api('/me', { method: 'PATCH', body: { currentPassword, password: newPassword } }));

  if (me.isLoading) return <Screen title="Household"><Loading /></Screen>;
  if (me.error || !me.data) return <Screen title="Household"><ErrorView error={me.error} onRetry={() => me.refetch()} /></Screen>;

  const { user, household, incomingInvites, outgoingInvites } = me.data;
  const shared = household.members.length > 1;

  const invite = async () => {
    setInviteMsg(null);
    const email = inviteEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setInviteMsg('Enter a valid email address');
    try {
      await sendInvite.mutateAsync(email);
      setInviteEmail('');
    } catch (e) {
      setInviteMsg((e as Error).message);
    }
  };

  const submitPassword = async () => {
    setPwMsg(null);
    if (newPassword.length < 8) return setPwMsg({ tone: 'danger', text: 'New password must be at least 8 characters' });
    try {
      await changePassword.mutateAsync();
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ tone: 'success', text: 'Password updated' });
    } catch (e) {
      setPwMsg({ tone: 'danger', text: (e as Error).message });
    }
  };

  const onError = (title: string) => ({ onError: (e: Error) => notify(title, e.message) });

  const invitesBlock = incomingInvites.map((inv) => (
    <View key={inv.id} style={{ borderRadius: radius.lg, overflow: 'hidden', marginBottom: space.lg }}>
      <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: space.xl, gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Avatar name={inv.inviterName} size={44} color="rgba(255,255,255,0.25)" />
          <View style={{ flex: 1 }}>
            <T variant="h3" color="#fff">{inv.inviterName} invited you to join {inv.householdName}</T>
            <T variant="caption" color="rgba(255,255,255,0.8)">{inv.inviterEmail} · {relativeTime(inv.createdAt)}</T>
          </View>
        </View>
        <T variant="caption" color="rgba(255,255,255,0.85)">
          You'll share accounts, transactions and buckets.{shared ? '' : ' Since you are the only member of your current household, your accounts and buckets will move into the shared household.'}
        </T>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            title="Accept"
            icon="checkmark"
            variant="secondary"
            loading={acceptInvite.isPending}
            onPress={() => acceptInvite.mutate(inv.id, onError("Couldn't accept invite"))}
          />
          <Button title="Decline" variant="light" onPress={() => declineInvite.mutate(inv.id, onError("Couldn't decline invite"))} />
        </View>
      </LinearGradient>
    </View>
  ));

  const left = (
    <>
      <Section title="Your profile" icon="person-circle-outline">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md }}>
          <Avatar name={user.name} size={52} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T variant="h3" numberOfLines={1}>{user.name}</T>
            <T variant="caption" numberOfLines={1}>{user.email}</T>
          </View>
        </View>
        <Divider />
        <EditableField label="Name" value={user.name} saving={updateName.isPending} onSave={(v) => updateName.mutateAsync(v)} />
      </Section>

      <Section title="Household" icon="home-outline" description={shared ? 'Everyone here sees the same accounts, transactions and buckets.' : 'Invite your partner to manage money together.'}>
        <EditableField label="Household name" value={household.name} saving={updateHousehold.isPending} onSave={(v) => updateHousehold.mutateAsync(v)} />
        <Divider style={{ marginVertical: space.sm }} />
        <T variant="label" style={{ marginTop: space.sm, marginBottom: space.xs }}>Members</T>
        {household.members.map((m, i) => (
          <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
            <Avatar name={m.name} size={36} color={AVATAR_COLORS[i % AVATAR_COLORS.length]} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="bodyStrong" numberOfLines={1}>{m.name}</T>
              <T variant="caption" numberOfLines={1}>{m.email}</T>
            </View>
            {m.id === user.id && <Badge label="You" tone="primary" />}
          </View>
        ))}
        {shared && (
          <View style={{ marginTop: space.md }}>
            <Button
              title="Leave household"
              variant="danger"
              icon="exit-outline"
              size="sm"
              onPress={() =>
                confirm(
                  'Leave this household?',
                  "Shared accounts and buckets stay with the other members. You'll start over with an empty household.",
                  () => leave.mutate(undefined, onError("Couldn't leave household")),
                  'Leave',
                )
              }
            />
          </View>
        )}
      </Section>
    </>
  );

  const right = (
    <>
      <Section title="Invite your partner" icon="person-add-outline" description="Send an invite to their email address.">
        <Input
          label="Partner's email"
          value={inviteEmail}
          onChangeText={setInviteEmail}
          placeholder="partner@example.com"
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          error={inviteMsg}
          onSubmitEditing={invite}
          returnKeyType="send"
        />
        <Button title="Send invite" icon="paper-plane-outline" onPress={invite} loading={sendInvite.isPending} disabled={!inviteEmail.trim()} />
        <View style={{ flexDirection: 'row', gap: 6, marginTop: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }}>
          <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} style={{ marginTop: 1 }} />
          <T variant="caption" style={{ flex: 1, fontSize: 12 }}>
            We don't send emails yet. Ask your partner to sign up (or sign in) with this email. The invite will be waiting on their Household page.
          </T>
        </View>

        {outgoingInvites.length > 0 && (
          <>
            <T variant="label" style={{ marginTop: space.lg, marginBottom: space.xs }}>Pending invites</T>
            {outgoingInvites.map((inv) => (
              <View key={inv.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="hourglass-outline" size={16} color={colors.warning} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="bodyStrong" numberOfLines={1}>{inv.email}</T>
                  <T variant="caption">Invited by {inv.inviterName.split(' ')[0]} · {relativeTime(inv.createdAt)}</T>
                </View>
                <Button title="Cancel" size="sm" variant="ghost" onPress={() => cancelInvite.mutate(inv.id, onError("Couldn't cancel invite"))} />
              </View>
            ))}
          </>
        )}
      </Section>

      <Section title="Change password" icon="lock-closed-outline">
        {pwMsg && <Banner tone={pwMsg.tone} title={pwMsg.text} />}
        <Input label="Current password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry autoComplete="current-password" />
        <Input label="New password" value={newPassword} onChangeText={setNewPassword} secureTextEntry autoComplete="new-password" placeholder="At least 8 characters" onSubmitEditing={submitPassword} />
        <Button title="Update password" variant="secondary" onPress={submitPassword} loading={changePassword.isPending} disabled={!currentPassword || !newPassword} />
      </Section>
    </>
  );

  return (
    <Screen title="Household" subtitle="Profile, partner and account settings" onRefresh={() => me.refetch()} refreshing={me.isRefetching}>
      {invitesBlock}
      {isWide ? (
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>{left}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{right}</View>
        </View>
      ) : (
        <>
          {left}
          {right}
        </>
      )}
      <Button title="Sign out" variant="secondary" icon="log-out-outline" onPress={() => void signOut()} full />
      <T variant="caption" center style={{ marginTop: space.lg, fontSize: 12 }} color={colors.textSubtle}>
        Connected to {API_URL}
      </T>
    </Screen>
  );
}
