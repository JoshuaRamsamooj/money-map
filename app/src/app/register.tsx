import { useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { AuthShell } from '@/components/AuthShell';
import { Banner, Button, Input, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { colors, space } from '@/theme';

export default function Register() {
  const { signUp } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    if (password.length < 8) return setError('Password must be at least 8 characters');
    setBusy(true);
    try {
      await signUp(name.trim(), email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Takes 30 seconds. No email verification needed.">
      {error && <Banner tone="danger" title={error} />}
      <Input label="Your name" value={name} onChangeText={setName} autoComplete="name" placeholder="Jordan Lee" />
      <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@example.com" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="At least 8 characters" onSubmitEditing={submit} returnKeyType="go" />
      <Button title="Create account" onPress={submit} loading={busy} size="lg" full />
      <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: space.xl, gap: 6 }}>
        <T variant="caption" style={{ fontSize: 14 }}>Already have an account?</T>
        <Link href="/login" replace>
          <T variant="bodyStrong" color={colors.primary} style={{ fontSize: 14 }}>Sign in</T>
        </Link>
      </View>
    </AuthShell>
  );
}
