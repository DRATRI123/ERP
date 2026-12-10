import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { routes } from '../../navigation/routes';
import { useTheme } from '../../theme';

type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home-outline' },
  { name: 'billing', title: 'Billing', icon: 'receipt-outline' },
  { name: 'products', title: 'Products', icon: 'cube-outline' },
  { name: 'reports', title: 'Reports', icon: 'bar-chart-outline' },
  { name: 'settings', title: 'Settings', icon: 'settings-outline' },
];

export default function TabsLayout() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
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
            options={{ title: t.title, tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} color={String(color)} size={size} /> }}
          />
        ))}
      </Tabs>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Create bill"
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
        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 16 }}>Create bill</Text>
      </Pressable>
    </View>
  );
}
