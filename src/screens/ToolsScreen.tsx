import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { InfoCard } from '../components/InfoCard';
import { Screen } from '../components/Screen';
import { useTheme } from '../theme/ThemeProvider';
import { spacing, typography } from '../theme/tokens';
import { useMenuStore } from '../store/menuStore';
import { isToolId, TOOLS } from './tools/toolList';
import { ToolRunner } from './tools/ToolRunner';
import type { ToolId } from './tools/ToolRunner';

export function ToolsScreen() {
  const t = useTheme();
  const [open, setOpen] = useState<ToolId | null>(null);
  const intent = useMenuStore(s => s.intent);
  const clearIntent = useMenuStore(s => s.clearIntent);
  useEffect(() => {
    if (intent?.kind === 'tool') {
      if (isToolId(intent.id)) setOpen(intent.id);
      clearIntent();
    }
  }, [intent, clearIntent]);
  return (
    <>
      <Screen title="Tools" subtitle="Handy things your phone's sensors can do">
        <InfoCard flush>
          {TOOLS.map((tool, i) => (
            <Pressable
              key={tool.id}
              accessibilityRole="button"
              accessibilityLabel={`${tool.title}: ${tool.summary}`}
              onPress={() => setOpen(tool.id)}
              style={({ pressed }) => [styles.row, { borderColor: t.border, opacity: pressed ? 0.7 : 1, borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth }]}>
              <View style={{ flex: 1 }}>
                <Text style={[typography.heading, { color: t.text }]}>{tool.title}</Text>
                <Text style={[typography.body, { color: t.textMuted }]}>{tool.summary}</Text>
                <Text style={[typography.label, { color: t.textMuted }]}>{tool.uses}</Text>
              </View>
              <Text style={[typography.heading, { color: t.primary }]}>›</Text>
            </Pressable>
          ))}
        </InfoCard>
        <Text style={[typography.label, { color: t.textMuted }]}>
          These tools use real sensor readings and the camera's published specifications. Measurements are estimates, and each tool says what can
          make it less accurate.
        </Text>
      </Screen>
      <ToolRunner toolId={open} onClose={() => setOpen(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, gap: spacing.md },
});
