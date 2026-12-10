import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { I18nProvider } from '../i18n/context';
import { Gate } from '../screens/Gate';
import { SessionProvider } from '../state/session';
import { ThemePreferenceContext, useTheme, type ThemePreference } from '../theme';

const THEME_KEY = 'billing.theme';

function Navigator() {
  const { c, dark } = useTheme();
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Gate>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: c.surface },
            headerTintColor: c.text,
            headerTitleStyle: { fontWeight: '700' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: c.background },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="scan" options={{ title: 'Scan barcode', presentation: 'modal' }} />
          <Stack.Screen name="bill/new" options={{ title: 'New bill' }} />
          <Stack.Screen name="document/[id]" options={{ title: 'Document' }} />
          <Stack.Screen name="product/[id]" options={{ title: 'Product' }} />
          <Stack.Screen name="party/[id]" options={{ title: 'Party' }} />
          <Stack.Screen name="report/[name]" options={{ title: 'Report' }} />
          <Stack.Screen name="business/[id]" options={{ title: 'Business' }} />
          <Stack.Screen name="backup" options={{ title: 'Backup & restore' }} />
          <Stack.Screen name="payment" options={{ title: 'Payment' }} />
        </Stack>
      </Gate>
    </>
  );
}

export default function RootLayout() {
  const [pref, setPrefState] = useState<ThemePreference>('system');
  useEffect(() => {
    void SecureStore.getItemAsync(THEME_KEY).then((v) => {
      if (v === 'light' || v === 'dark' || v === 'system') setPrefState(v);
    });
  }, []);
  const setPref = (p: ThemePreference) => {
    setPrefState(p);
    void SecureStore.setItemAsync(THEME_KEY, p);
  };
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemePreferenceContext.Provider value={{ pref, setPref }}>
          <I18nProvider>
            <SessionProvider>
              <Navigator />
            </SessionProvider>
          </I18nProvider>
        </ThemePreferenceContext.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
