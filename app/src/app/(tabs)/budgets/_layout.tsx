import { Stack } from 'expo-router';
import { colors } from '@/theme';

// Detail screens always have the section list underneath (see lib/navigation.ts).
export const unstable_settings = { anchor: 'index' };

export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
