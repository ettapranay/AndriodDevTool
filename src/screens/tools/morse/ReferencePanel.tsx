import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { InfoCard } from '../../../components/InfoCard';
import { Segmented } from '../../../components/Segmented';
import { encodeText, searchReference } from '../../../core/morse';
import { searchQCodes } from '../../../core/qcodes';
import { useMorsePlayer } from '../../../hooks/useMorsePlayer';
import { useTheme } from '../../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../../theme/tokens';
import { SpeedControls } from './MorseControls';

type Kind = 'morse' | 'q';

function PlayButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.play, { backgroundColor: t.surfaceAlt, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[typography.label, { color: t.primary }, styles.bold]}>Play</Text>
    </Pressable>
  );
}

/** The full Morse table and the common Q-codes, both searchable, with a Play button on every row (sound only). */
export function ReferencePanel() {
  const t = useTheme();
  const [kind, setKind] = useState<Kind>('morse');
  const [query, setQuery] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const player = useMorsePlayer();
  const say = (text: string) => player.play(encodeText(text).morse, { sound: true });

  const morse = kind === 'morse' ? searchReference(query) : [];
  const qcodes = kind === 'q' ? searchQCodes(query) : [];

  return (
    <>
      <InfoCard>
        <Segmented
          options={[
            { key: 'morse' as Kind, label: 'Morse codes' },
            { key: 'q' as Kind, label: 'Q-codes' },
          ]}
          selected={kind}
          onSelect={k => {
            player.stop();
            setKind(k);
            setQuery('');
          }}
        />
        <TextInput
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Search"
          placeholder={kind === 'morse' ? 'Search a character or a Morse code, like K or -.-' : 'Search a Q-code or its meaning…'}
          placeholderTextColor={t.textMuted}
          style={[styles.search, typography.body, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt }]}
        />
        <View style={{ marginTop: spacing.md }}>
          <SpeedControls />
        </View>
        {player.message ? <Text style={[typography.body, { color: t.warning, marginTop: spacing.sm }]}>{player.message}</Text> : null}
      </InfoCard>

      {kind === 'q' ? (
        <InfoCard>
          <Pressable accessibilityRole="button" onPress={() => setShowInfo(s => !s)}>
            <Text style={[typography.body, { color: t.primary }, styles.semibold]}>{showInfo ? 'Hide' : 'What are Q-codes?'}</Text>
          </Pressable>
          {showInfo ? (
            <Text style={[typography.body, { color: t.text, marginTop: spacing.sm }]}>
              Q-codes are three-letter shortcuts radio operators send in Morse. Each one is a statement when sent alone and a question when followed by a
              question mark. This is the commonly used set, not every Q-code. Play sends the three letters.
            </Text>
          ) : null}
        </InfoCard>
      ) : null}

      <InfoCard>
        {kind === 'morse' ? (
          morse.length === 0 ? (
            <Text style={[typography.body, { color: t.textMuted }]}>No character or code matches “{query}”.</Text>
          ) : (
            morse.map(([c, p]) => (
              <View key={c} style={[styles.row, { borderColor: t.border }]}>
                <PlayButton label={`Play ${c}`} onPress={() => player.play(p, { sound: true })} />
                <Text style={[styles.pattern, { color: t.primary }]} accessibilityLabel={`Pattern ${p.replace(/\./g, 'dot ').replace(/-/g, 'dash ')}`}>
                  {p}
                </Text>
                <Text style={[typography.heading, styles.char, { color: t.text }]}>{c}</Text>
              </View>
            ))
          )
        ) : qcodes.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No Q-code matches “{query}”.</Text>
        ) : (
          qcodes.map(q => (
            <View key={q.code} style={[styles.row, styles.rowTop, { borderColor: t.border }]}>
              <PlayButton label={`Play ${q.code}`} onPress={() => say(q.code)} />
              <Text style={[typography.heading, { color: t.primary }, styles.codeCol]}>{q.code}</Text>
              <View style={styles.grow}>
                <Text style={[typography.body, { color: t.text }]}>{q.statement}</Text>
                <Text style={[typography.body, { color: t.textMuted }]}>{q.question}</Text>
              </View>
            </View>
          ))
        )}
      </InfoCard>
    </>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: '700' },
  semibold: { fontWeight: '600' },
  rowTop: { alignItems: 'flex-start' },
  codeCol: { width: 52 },
  grow: { flex: 1 },
  search: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  play: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: radius.pill },
  pattern: { fontSize: 20, fontWeight: '700', letterSpacing: 3, flex: 1 },
  char: { width: 36, textAlign: 'center' },
});
