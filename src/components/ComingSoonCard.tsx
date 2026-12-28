import React from 'react';
import { Text } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { typography } from '../theme/tokens';
import { InfoCard } from './InfoCard';

/** Honest placeholder for a module that is not built yet (no fake data). */
export function ComingSoonCard({ title, phase, items }: { title: string; phase: string; items: string[] }) {
  const t = useTheme();
  return (
    <InfoCard title={title}>
      <Text style={[typography.body, { color: t.textMuted }]}>
        Planned for {phase}. Will show: {items.join(', ')}.
      </Text>
    </InfoCard>
  );
}
