import { router, Stack, useLocalSearchParams } from 'expo-router';

import { Loading, Screen } from '../components/ui';
import { useSession } from '../state/session';
import { BusinessForm } from './BusinessForm';

export function BusinessScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession();
  const initial = id === 'new' ? undefined : s.businesses.find((b) => b.id === id);
  if (id !== 'new' && !initial) return <Loading />;
  return (
    <Screen>
      <Stack.Screen options={{ title: initial ? 'Business profile' : 'New business' }} />
      <BusinessForm
        initial={initial}
        onSaved={async (b) => {
          await s.reload();
          if (!initial) await s.selectBusiness(b.id);
          router.back();
        }}
      />
    </Screen>
  );
}
