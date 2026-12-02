import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, gradients, radius, space } from '@/theme';
import { T, useResponsive } from './ui';

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string }[] = [
  { icon: 'albums-outline', title: 'Buckets that add up', text: 'Save for a car or a trip across several real accounts, without ever double-counting a dollar.' },
  { icon: 'people-outline', title: 'Better together', text: 'Invite your partner and manage shared money in one place.' },
  { icon: 'bar-chart-outline', title: 'Know your cashflow', text: 'See where money comes from and where it goes, month by month.' },
];

export function Logo({ light }: { light?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <LinearGradient colors={light ? ['#ffffff', '#E0E7FF'] : gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="layers" size={20} color={light ? colors.primary : '#fff'} />
      </LinearGradient>
      <T variant="h2" color={light ? '#fff' : colors.text}>MoneyMap</T>
    </View>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { isWide } = useResponsive();
  const form = (
    <View style={{ width: '100%', maxWidth: 400, alignSelf: 'center' }}>
      {!isWide && <View style={{ marginBottom: space.xxl }}><Logo /></View>}
      <T variant="h1">{title}</T>
      <T variant="caption" style={{ marginTop: 6, marginBottom: space.xl, fontSize: 15 }}>{subtitle}</T>
      {children}
    </View>
  );
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.surface }}>
      {isWide && (
        <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, padding: 56, justifyContent: 'space-between' }}>
          <Logo light />
          <View style={{ gap: space.xl, maxWidth: 440 }}>
            <T variant="display" color="#fff">Every dollar, given a job.</T>
            {FEATURES.map((f) => (
              <View key={f.title} style={{ flexDirection: 'row', gap: space.lg }}>
                <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={f.icon} size={22} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="bodyStrong" color="#fff">{f.title}</T>
                  <T variant="caption" color="rgba(255,255,255,0.8)" style={{ marginTop: 2 }}>{f.text}</T>
                </View>
              </View>
            ))}
          </View>
          <T variant="caption" color="rgba(255,255,255,0.6)">Your data stays on your own server.</T>
        </LinearGradient>
      )}
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.xl }} keyboardShouldPersistTaps="handled">
            {form}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
