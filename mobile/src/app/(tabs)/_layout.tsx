import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '../../i18n/context';
import type { UiKey } from '../../i18n/ui';
import { routes } from '../../navigation/routes';
import { useTheme } from '../../theme';

type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { name: string; title: UiKey; icon: IconName }[] = [
  { name: 'index', title: 'tab.home', icon: 'home-outline' },
  { name: 'billing', title: 'tab.billing', icon: 'receipt-outline' },
  { name: 'products', title: 'tab.products', icon: 'cube-outline' },
  { name: 'reports', title: 'tab.reports', icon: 'bar-chart-outline' },
  { name: 'settings', title: 'tab.settings', icon: 'settings-outline' },
];

export default function TabsLayout() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { tr } = useT();
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: c.surface },
          headerTintColor: c.text,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          tabBarActiveTintColor: c.primary,
          tabBarInactiveTintColor: c.textMuted,
          tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, height: 64 + insets.bottom, paddingTop: 6 },
          tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
          sceneStyle: { backgroundColor: c.background },
        }}
      >
        {TABS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            options={{ title: tr(t.title), tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} color={String(color)} size={size} /> }}
          />
        ))}
      </Tabs>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('fab.createBill')}
        onPress={() => router.push(routes.newBill('sales_invoice'))}
        style={({ pressed }) => ({
          position: 'absolute',
          right: 20,
          bottom: 64 + insets.bottom + 16,
          height: 56,
          paddingHorizontal: 20,
          borderRadius: 28,
          backgroundColor: c.primary,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          elevation: 6,
          shadowColor: '#000',
          shadowOpacity: 0.2,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 4 },
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Ionicons name="add" size={24} color="#FFFFFF" />
        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 16 }}>{tr('fab.createBill')}</Text>
      </Pressable>
    </View>
  );
}
