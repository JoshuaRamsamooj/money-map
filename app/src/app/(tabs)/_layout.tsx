import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { Ionicons } from '@expo/vector-icons';
import { Logo } from '@/components/AuthShell';
import { Avatar, T, useResponsive, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useMe } from '@/lib/queries';
import { colors, font, radius, space } from '@/theme';

const NAV: { name: string; label: string; icon: IconName; iconActive: IconName; mobile: boolean }[] = [
  { name: 'index', label: 'Home', icon: 'home-outline', iconActive: 'home', mobile: true },
  { name: 'accounts', label: 'Accounts', icon: 'wallet-outline', iconActive: 'wallet', mobile: true },
  { name: 'buckets', label: 'Buckets', icon: 'albums-outline', iconActive: 'albums', mobile: true },
  { name: 'budgets', label: 'Budgets', icon: 'pie-chart-outline', iconActive: 'pie-chart', mobile: true },
  { name: 'activity', label: 'Activity', icon: 'receipt-outline', iconActive: 'receipt', mobile: true },
  { name: 'cashflow', label: 'Cashflow', icon: 'bar-chart-outline', iconActive: 'bar-chart', mobile: true },
  { name: 'import', label: 'Import', icon: 'cloud-upload-outline', iconActive: 'cloud-upload', mobile: false },
  { name: 'settings', label: 'Household', icon: 'people-outline', iconActive: 'people', mobile: false },
];

function useTabPress({ state, emitter, navigateToTab }: BottomTabBarProps) {
  return (routeKey: string) => {
    const focused = state.routes[state.index]?.key === routeKey;
    const event = emitter.emit({ type: 'tabPress', target: routeKey, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigateToTab(routeKey);
  };
}

function Sidebar(props: BottomTabBarProps) {
  const press = useTabPress(props);
  const { user } = useAuth();
  const me = useMe();
  const active = props.state.routes[props.state.index]?.name;
  const invites = me.data?.incomingInvites.length ?? 0;
  return (
    <View style={styles.sidebar}>
      <View style={{ paddingHorizontal: space.sm, marginBottom: space.xxl, marginTop: space.sm }}>
        <Logo />
      </View>
      <View style={{ gap: 2, flex: 1 }}>
        {NAV.map((item) => {
          const route = props.state.routes.find((r) => r.name === item.name);
          if (!route) return null;
          const focused = active === item.name;
          return (
            <Pressable
              key={item.name}
              onPress={() => press(route.key)}
              style={({ hovered }: any) => [styles.sideItem, focused ? styles.sideItemActive : hovered ? { backgroundColor: colors.surfaceAlt } : null]}
            >
              <Ionicons name={focused ? item.iconActive : item.icon} size={20} color={focused ? colors.primary : colors.textMuted} />
              <Text style={{ fontSize: 14, fontWeight: focused ? font.semibold : font.medium, color: focused ? colors.primary : colors.text, flex: 1 }}>{item.label}</Text>
              {item.name === 'settings' && invites > 0 && (
                <View style={styles.dot}>
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: font.bold }}>{invites}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
      {user && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.lg }}>
          <View style={{ flexDirection: 'row' }}>
            {(me.data?.household.members ?? [user]).slice(0, 3).map((m, i) => (
              <View key={m.id} style={{ marginLeft: i ? -10 : 0 }}>
                <Avatar name={m.name} size={32} color={i ? colors.accent : colors.primary} />
              </View>
            ))}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 13 }}>{me.data?.household.name ?? user.name}</T>
            <T variant="caption" numberOfLines={1} style={{ fontSize: 12 }}>{user.email}</T>
          </View>
        </View>
      )}
    </View>
  );
}

function BottomBar(props: BottomTabBarProps) {
  const press = useTabPress(props);
  const active = props.state.routes[props.state.index]?.name;
  return (
    <View style={[styles.bottom, { paddingBottom: Math.max(props.insets.bottom, 8) }]}>
      {NAV.filter((n) => n.mobile).map((item) => {
        const route = props.state.routes.find((r) => r.name === item.name);
        if (!route) return null;
        const focused = active === item.name;
        return (
          <Pressable key={item.name} onPress={() => press(route.key)} style={styles.bottomItem} accessibilityRole="tab" accessibilityState={{ selected: focused }}>
            <View style={[styles.bottomIcon, focused && { backgroundColor: colors.primarySoft }]}>
              <Ionicons name={focused ? item.iconActive : item.icon} size={22} color={focused ? colors.primary : colors.textMuted} />
            </View>
            <Text style={{ fontSize: 11, marginTop: 2, fontWeight: focused ? font.semibold : font.medium, color: focused ? colors.primary : colors.textMuted }}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const { isWide } = useResponsive();
  return (
    <Tabs
      // Back returns to the previously visited tab (e.g. Activity -> Cashflow after a drill-down).
      // The default, 'firstRoute', always jumps to Home.
      backBehavior="history"
      tabBar={(props) => (isWide ? <Sidebar {...props} /> : <BottomBar {...props} />)}
      // Leaving a section resets it to its list, so a tab never reopens on a stale detail page.
      screenOptions={{ headerShown: false, popToTopOnBlur: true, tabBarPosition: isWide ? 'left' : 'bottom', sceneStyle: { backgroundColor: colors.bg } }}
    >
      {NAV.map((n) => (
        <Tabs.Screen key={n.name} name={n.name} options={{ title: n.label }} />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    width: 240,
    backgroundColor: colors.surface,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: space.xl,
  },
  sideItem: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, height: 42, borderRadius: radius.md },
  sideItemActive: { backgroundColor: colors.primarySoft },
  dot: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  bottom: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  bottomItem: { flex: 1, alignItems: 'center' },
  bottomIcon: { width: 52, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
