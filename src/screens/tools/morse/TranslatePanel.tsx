import React, { useMemo, useState } from 'react';
import { Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { InfoCard } from '../../../components/InfoCard';
import { decodeMorse, encodeText } from '../../../core/morse';
import { useMorsePlayer } from '../../../hooks/useMorsePlayer';
import { copyText, pasteText } from '../../../native/morsePlayer';
import { useTheme } from '../../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../../theme/tokens';
import { OutputChips, Pill, SpeedControls, Transport } from './MorseControls';

type Direction = 'textToMorse' | 'morseToText';
const SAMPLE: Record<Direction, string> = { textToMorse: 'Hello World', morseToText: '.... . .-.. .-.. --- / .-- --- .-. .-.. -..' };

/** Converts in both directions as you type, and plays the Morse on sound, vibration and flashlight. */
export function TranslatePanel() {
  const t = useTheme();
  const [direction, setDirection] = useState<Direction>('textToMorse');
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const player = useMorsePlayer();

  const result = useMemo(() => {
    if (direction === 'textToMorse') {
      const r = encodeText(input);
      return { output: r.morse, empty: r.empty, problem: r.skipped.length ? `Skipped (no Morse code exists for): ${r.skipped.join(' ')}` : null, morse: r.morse };
    }
    const r = decodeMorse(input);
    return {
      output: r.text,
      empty: r.empty,
      problem: r.invalid.length ? `Not valid Morse: ${r.invalid.join('  ')}. Shown as "?".` : null,
      morse: input,
    };
  }, [direction, input]);

  const flash = (m: string) => setNotice(m);

  const swap = () => {
    // The result becomes the new input, so you can check a round trip.
    const next = direction === 'textToMorse' ? 'morseToText' : 'textToMorse';
    player.stop();
    setInput(result.empty ? '' : result.output);
    setDirection(next);
    setNotice(null);
  };

  const paste = () => {
    const text = pasteText();
    if (text == null || text === '') flash('The clipboard is empty or could not be read.');
    else {
      setInput(text);
      setNotice(null);
    }
  };

  const copy = () => {
    if (result.empty) return flash('There is nothing to copy yet.');
    flash(copyText(result.output) ? 'Copied.' : 'Could not copy.');
  };

  const share = async () => {
    if (result.empty) return flash('There is nothing to share yet.');
    try {
      await Share.share({ message: result.output });
    } catch {
      flash('Sharing is not available.');
    }
  };

  const inputLabel = direction === 'textToMorse' ? 'Text' : 'Morse code';
  const outputLabel = direction === 'textToMorse' ? 'Morse code' : 'Text';

  return (
    <>
      <InfoCard>
        <Text style={[typography.label, { color: t.textMuted }]}>{inputLabel}</Text>
        <TextInput
          value={input}
          onChangeText={v => {
            setInput(v);
            setNotice(null);
          }}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={`${inputLabel} input`}
          placeholder={direction === 'textToMorse' ? 'Enter the text that should be translated to Morse code.' : 'Enter Morse code: letters separated by spaces, words by "/".'}
          placeholderTextColor={t.textMuted}
          style={[styles.input, typography.body, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt }]}
        />
        <View style={[styles.row, { marginTop: spacing.sm }]}>
          <Pill label="Paste" onPress={paste} />
          <Pill label="Clear" onPress={() => { player.stop(); setInput(''); setNotice(null); }} disabled={!input} />
          <Pill label="Sample" onPress={() => { setInput(SAMPLE[direction]); setNotice(null); }} />
        </View>
      </InfoCard>

      <View style={styles.swapRow}>
        <Text style={[typography.body, { color: t.textMuted }]}>{direction === 'textToMorse' ? 'Text → Morse' : 'Morse → Text'}</Text>
        <Pill label="Swap direction" onPress={swap} accessibilityLabel="Swap direction" />
      </View>

      <InfoCard>
        <Text style={[typography.label, { color: t.textMuted }]}>{outputLabel}</Text>
        <Text selectable accessibilityLabel={`${outputLabel} result`} style={[styles.output, typography.heading, { color: result.empty ? t.textMuted : t.text }]}>
          {result.empty ? (input.trim() ? 'Nothing could be converted.' : 'The result appears here.') : result.output}
        </Text>
        {result.problem ? <Text style={[typography.body, { color: t.warning, marginTop: spacing.sm }]}>{result.problem}</Text> : null}
        <View style={[styles.row, { marginTop: spacing.sm }]}>
          <Pill label="Copy" onPress={copy} disabled={result.empty} />
          <Pill label="Share" onPress={share} disabled={result.empty} />
        </View>
        {notice ? (
          <Text accessibilityLiveRegion="polite" style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>
            {notice}
          </Text>
        ) : null}
      </InfoCard>

      <InfoCard title="Play it">
        <OutputChips />
        <View style={{ height: spacing.md }} />
        <SpeedControls />
        <View style={{ height: spacing.md }} />
        <Transport
          status={player.status}
          index={player.index}
          total={player.total}
          disabled={result.empty}
          onPlay={() => player.play(result.morse)}
          onPause={player.pause}
          onResume={player.resume}
          onStop={player.stop}
        />
        {player.message ? <Text style={[typography.body, { color: t.warning, marginTop: spacing.sm }]}>{player.message}</Text> : null}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Timing follows international Morse: a dash is 3 dots, letters are 3 dots apart and words 7. Speed is in words per minute (PARIS). The flashlight and
          vibration run beside the sound; the speaker can lag the light by a few hundredths of a second.
        </Text>
      </InfoCard>
    </>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 110, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: spacing.md, textAlignVertical: 'top', marginTop: spacing.xs },
  output: { marginTop: spacing.xs, minHeight: 48 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  swapRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
