import { useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { AuthShell } from '@/components/AuthShell';
import { Banner, Button, Input, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { colors, space } from '@/theme';

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to see where your money stands.">
      {error && <Banner tone="danger" title={error} />}
      <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@example.com" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••" onSubmitEditing={submit} returnKeyType="go" />
      <Button title="Sign in" onPress={submit} loading={busy} size="lg" full />
      <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: space.xl, gap: 6 }}>
        <T variant="caption" style={{ fontSize: 14 }}>New here?</T>
        <Link href="/register" replace>
          <T variant="bodyStrong" color={colors.primary} style={{ fontSize: 14 }}>Create an account</T>
        </Link>
      </View>
    </AuthShell>
  );
}
