import { router } from 'expo-router';

import { Card, ListItem, Screen, SectionTitle, T } from '../components/ui';
import { REPORT_GROUPS, routes } from '../navigation/routes';
import { space } from '../theme';

export function ReportsScreen() {
  return (
    <Screen>
      <T tone="muted" size="small">
        Reports are computed from your stored bills, payments and the double-entry books. GST figures are working figures to help
        you prepare returns; verify them (or have your accountant verify them) before filing.
      </T>
      {REPORT_GROUPS.map((g) => (
        <Card key={g.title} style={{ padding: 0, overflow: 'hidden', marginTop: space.lg }}>
          <SectionTitle>{`  ${g.title}`}</SectionTitle>
          {g.items.map((i) => (
            <ListItem key={i.name} title={i.label} subtitle={i.hint} onPress={() => router.push(routes.report(i.name))} />
          ))}
        </Card>
      ))}
    </Screen>
  );
}
