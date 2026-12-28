import React from 'react';
import { Text } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { Screen } from '../../components/Screen';
import { useTheme } from '../../theme/ThemeProvider';
import { typography } from '../../theme/tokens';

export type ToolProps = { onClose: () => void };

/** Shared layout for a tool: title, a short how-to card, then the tool itself. */
export function ToolFrame({
  title,
  subtitle,
  howTo,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  howTo: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <Screen title={title} subtitle={subtitle} onBack={onClose}>
      <InfoCard>
        <Text style={[typography.body, { color: t.text }]}>{howTo}</Text>
      </InfoCard>
      {children}
    </Screen>
  );
}
