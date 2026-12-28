import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { InfoCard } from '../../../components/InfoCard';
import { MORSE_TABLE } from '../../../core/morse';
import {
  accuracy,
  checkAnswer,
  effectiveSettings,
  LearnAnswer,
  LearnDirection,
  LearnMode,
  LearnRecord,
  LearnSettings,
  LEARN_LEVELS,
  makeQuestion,
  MAX_LEVEL,
  MIN_CUSTOM_CHARS,
  poolOf,
  Question,
  SESSION_LENGTH,
} from '../../../core/morseLearn';
import { useMorsePlayer } from '../../../hooks/useMorsePlayer';
import { useMorseStore } from '../../../store/morseStore';
import { useTheme } from '../../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../../theme/tokens';
import { Pill, SpeedControls } from './MorseControls';

const MODES: { key: LearnMode; label: string; hint: string }[] = [
  { key: 'normal', label: 'Normal', hint: 'You see and hear each code.' },
  { key: 'silent', label: 'Silent mode', hint: 'You only see the code. No sound.' },
  { key: 'listening', label: 'Listening exercise', hint: 'You only hear the code. Nothing is shown.' },
];
const DIRECTIONS: { key: LearnDirection; label: string }[] = [
  { key: 'morseToText', label: 'Morse to text' },
  { key: 'textToMorse', label: 'Text to Morse' },
  { key: 'both', label: 'Both' },
];
const ANSWERS: { key: LearnAnswer; label: string }[] = [
  { key: 'type', label: 'Type answer' },
  { key: 'select', label: 'Select answer' },
  { key: 'button', label: 'Send by buttons' },
];

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, { borderColor: selected ? t.primary : t.border, backgroundColor: selected ? t.primaryContainer : t.surfaceAlt }]}>
      <Text style={[typography.body, { color: t.text }, styles.centerText, selected ? styles.bold : styles.regular]}>{label}</Text>
    </Pressable>
  );
}

const spaced = (morse: string) => morse.split('').join(' ');
const modeLabel = (m: LearnMode) => MODES.find(x => x.key === m)!.label;
const dirLabel = (d: LearnDirection) => DIRECTIONS.find(x => x.key === d)!.label;
const answerLabel = (a: LearnAnswer) => ANSWERS.find(x => x.key === a)!.label;

/** Practice mode: levels, three modes, three directions and three ways to answer, with saved history. */
export function LearnPanel() {
  const settings = useMorseStore(s => s.learn);
  const setLearn = useMorseStore(s => s.setLearn);
  const history = useMorseStore(s => s.history);
  const clearHistory = useMorseStore(s => s.clearHistory);
  const addRecord = useMorseStore(s => s.addRecord);
  const [view, setView] = useState<'settings' | 'session' | 'history'>('settings');
  const [customOpen, setCustomOpen] = useState(false);
  const t = useTheme();

  const pool = poolOf(settings);
  const eff = effectiveSettings(settings);
  const notes: string[] = [];
  if (eff.direction !== settings.direction) notes.push(eff.mode === 'listening' ? 'Listening plays the Morse, so questions are Morse to text.' : 'Sending with buttons answers in Morse, so questions are Text to Morse.');
  if (eff.answer !== settings.answer) notes.push('Listening cannot use buttons, so you will pick from choices.');

  if (view === 'session') {
    return (
      <LearnSession
        settings={settings}
        onFinish={(r: LearnRecord) => addRecord(r)}
        onExit={() => setView('settings')}
      />
    );
  }

  if (view === 'history') {
    return (
      <InfoCard title="History">
        {history.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No practice sessions yet. Finish one and it will appear here.</Text>
        ) : (
          history.map(h => (
            <View key={h.at} style={[styles.hist, { borderColor: t.border }]}>
              <Text style={[typography.heading, { color: t.text }]}>{`${h.correct} of ${h.total} correct (${accuracy(h)}%)`}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>{new Date(h.at).toLocaleString()}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>
                {h.custom ? 'Custom characters' : `Level ${h.level}`} · {modeLabel(h.mode)} · {dirLabel(h.direction)} · {answerLabel(h.answer)}
              </Text>
            </View>
          ))
        )}
        <View style={[styles.row, { marginTop: spacing.md }]}>
          <Pill label="Back" onPress={() => setView('settings')} />
          <Pill label="Clear history" tone="danger" disabled={history.length === 0} onPress={clearHistory} />
        </View>
      </InfoCard>
    );
  }

  const usingCustom = !!settings.custom;
  const toggleChar = (c: string) => {
    const cur = settings.custom ?? [];
    const next = cur.includes(c) ? cur.filter(x => x !== c) : [...cur, c];
    setLearn({ custom: next.length ? next : null });
  };

  return (
    <>
      <InfoCard>
        <View style={styles.between}>
          <Text style={[typography.heading, { color: t.primary }]}>Learning settings</Text>
          <Pill label="History" onPress={() => setView('history')} />
        </View>

        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.md }]}>Level</Text>
        <View style={styles.row}>
          <Text style={[typography.title, { color: t.text }, styles.levelNumber]}>{usingCustom ? '–' : settings.level}</Text>
          <Pill label="−" accessibilityLabel="Lower level" disabled={usingCustom || settings.level <= 1} onPress={() => setLearn({ level: settings.level - 1 })} />
          <Pill label="+" accessibilityLabel="Higher level" disabled={usingCustom || settings.level >= MAX_LEVEL} onPress={() => setLearn({ level: settings.level + 1 })} />
          <Pill label="Custom" selected={customOpen || usingCustom} onPress={() => setCustomOpen(o => !o)} />
        </View>
        <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>
          {`${pool.join(', ')} (${pool.length} characters${usingCustom ? ', custom' : `; level ${settings.level} of ${MAX_LEVEL} adds ${LEARN_LEVELS[settings.level - 1].join(' ')}`})`}
        </Text>
        {customOpen ? (
          <View style={{ marginTop: spacing.sm }}>
            <Text style={[typography.label, { color: t.textMuted }]}>Tap the characters you want to practise (at least {MIN_CUSTOM_CHARS}).</Text>
            <View style={[styles.row, { marginTop: spacing.xs }]}>
              {MORSE_TABLE.map(([c]) => (
                <Pill key={c} label={c} selected={!!settings.custom?.includes(c)} onPress={() => toggleChar(c)} accessibilityLabel={`Character ${c}`} />
              ))}
            </View>
            <View style={[styles.row, { marginTop: spacing.sm }]}>
              <Pill label="Use the level instead" disabled={!usingCustom} onPress={() => setLearn({ custom: null })} />
            </View>
            {settings.custom && settings.custom.length < MIN_CUSTOM_CHARS ? (
              <Text style={[typography.body, { color: t.warning }]}>Choose at least {MIN_CUSTOM_CHARS} characters, or the level is used.</Text>
            ) : null}
          </View>
        ) : null}

        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.md }]}>Mode</Text>
        <View style={styles.row}>
          {MODES.map(m => (
            <Choice key={m.key} label={m.label} selected={settings.mode === m.key} onPress={() => setLearn({ mode: m.key })} />
          ))}
        </View>
        <Text style={[typography.label, { color: t.textMuted }]}>{MODES.find(m => m.key === settings.mode)!.hint}</Text>

        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.md }]}>Direction</Text>
        <View style={styles.row}>
          {DIRECTIONS.map(d => (
            <Choice key={d.key} label={d.label} selected={settings.direction === d.key} onPress={() => setLearn({ direction: d.key })} />
          ))}
        </View>

        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.md }]}>Answers</Text>
        <View style={styles.row}>
          {ANSWERS.map(a => (
            <Choice key={a.key} label={a.label} selected={settings.answer === a.key} onPress={() => setLearn({ answer: a.key })} />
          ))}
        </View>
        {notes.map(n => (
          <Text key={n} style={[typography.body, { color: t.warning, marginTop: spacing.sm }]}>
            {n}
          </Text>
        ))}
      </InfoCard>

      <InfoCard title="Sound">
        <SpeedControls />
      </InfoCard>

      <Pill label="Start learning" tone="primary" disabled={pool.length < MIN_CUSTOM_CHARS} onPress={() => setView('session')} />
    </>
  );
}

// ---- one practice session ---------------------------------------------------------------------------------

function LearnSession({ settings, onFinish, onExit }: { settings: LearnSettings; onFinish: (r: LearnRecord) => void; onExit: () => void }) {
  const t = useTheme();
  const eff = effectiveSettings(settings);
  const pool = poolOf(settings);
  const player = useMorsePlayer();

  const [n, setN] = useState(1);
  const [correct, setCorrect] = useState(0);
  const [done, setDone] = useState(false);
  const [q, setQ] = useState<Question>(() => makeQuestion(pool, eff));
  const [given, setGiven] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [keyed, setKeyed] = useState('');
  const saved = useRef(false);

  const hears = eff.mode !== 'silent';
  const showsMorse = eff.mode !== 'listening';
  const answered = given !== null;
  const ok = answered && checkAnswer(q, given);

  const playQuestion = useCallback(() => player.play(q.morse, { sound: true }), [player, q.morse]);

  // Say the code as soon as a Morse-to-text question appears (Normal and Listening modes).
  const playRef = useRef(playQuestion);
  playRef.current = playQuestion;
  useEffect(() => {
    if (!done && hears && q.direction === 'morseToText') playRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, done]);

  const submit = (answer: string) => {
    if (answered) return;
    setGiven(answer);
    if (checkAnswer(q, answer)) setCorrect(c => c + 1);
    // In Text-to-Morse questions the code is played afterwards, as a reward and a reference.
    if (hears && q.direction === 'textToMorse') player.play(q.morse, { sound: true });
  };

  const next = () => {
    player.stop();
    if (n >= SESSION_LENGTH) {
      setDone(true);
      return;
    }
    setN(n + 1);
    setGiven(null);
    setTyped('');
    setKeyed('');
    setQ(makeQuestion(pool, eff, Math.random, q.char));
  };

  useEffect(() => {
    if (done && !saved.current) {
      saved.current = true;
      onFinish({ at: Date.now(), level: settings.level, custom: !!settings.custom, mode: settings.mode, direction: settings.direction, answer: settings.answer, correct, total: SESSION_LENGTH });
    }
  }, [done, correct, onFinish, settings]);

  const restart = () => {
    saved.current = false;
    setN(1);
    setCorrect(0);
    setDone(false);
    setGiven(null);
    setTyped('');
    setKeyed('');
    setQ(makeQuestion(pool, eff));
  };

  if (done) {
    const pct = Math.round((correct / SESSION_LENGTH) * 100);
    return (
      <InfoCard title="Session finished">
        <Text style={[typography.display, { color: t.primary }]}>
          {correct} / {SESSION_LENGTH}
        </Text>
        <Text style={[typography.body, { color: t.text }]}>
          {pct}% correct. {pct === 100 ? 'Perfect!' : pct >= 70 ? 'Nice work. Try the next level when you are ready.' : 'Keep practising. Repeating a level is the fastest way to learn.'}
        </Text>
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.xs }]}>Saved to History on this phone.</Text>
        <View style={[styles.row, { marginTop: spacing.md }]}>
          <Pill label="Practise again" tone="primary" onPress={restart} />
          <Pill label="Back to settings" onPress={onExit} />
        </View>
      </InfoCard>
    );
  }

  const prompt =
    q.direction === 'morseToText'
      ? showsMorse
        ? spaced(q.morse)
        : '? ? ?'
      : q.char;

  return (
    <>
      <InfoCard>
        <View style={styles.between}>
          <Text style={[typography.heading, { color: t.primary }]}>
            Question {n} of {SESSION_LENGTH}
          </Text>
          <Pill label="Quit" onPress={() => { player.stop(); onExit(); }} />
        </View>
        <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
          <View style={[styles.fill, { backgroundColor: t.primary, width: `${((n - (answered ? 0 : 1)) / SESSION_LENGTH) * 100}%` }]} />
        </View>
        <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.md }]}>
          {q.direction === 'morseToText'
            ? showsMorse
              ? 'Which character is this Morse code?'
              : 'Listen. Which character do you hear?'
            : 'Write the Morse code for this character.'}
        </Text>
        <Text accessibilityLabel={q.direction === 'morseToText' && !showsMorse ? 'A Morse character is playing' : `Prompt ${prompt}`} style={[styles.prompt, { color: t.text }]}>
          {prompt}
        </Text>
        {q.direction === 'morseToText' && hears ? (
          <View style={styles.row}>
            <Pill label={player.status === 'playing' ? 'Playing…' : 'Play again'} disabled={player.status === 'playing'} onPress={playQuestion} />
          </View>
        ) : null}
      </InfoCard>

      {!answered ? (
        <InfoCard title="Your answer">
          {q.answer === 'select' ? (
            <View style={styles.row}>
              {q.options.map(o => (
                <Pill key={o} label={q.direction === 'textToMorse' ? spaced(o) : o} onPress={() => submit(o)} accessibilityLabel={`Answer ${o}`} />
              ))}
            </View>
          ) : null}
          {q.answer === 'type' ? (
            <>
              <TextInput
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={q.direction === 'morseToText' ? 1 : 10}
                accessibilityLabel="Type your answer"
                placeholder={q.direction === 'morseToText' ? 'Type the character' : 'Type dots and dashes, like .-'}
                placeholderTextColor={t.textMuted}
                style={[styles.input, typography.heading, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt }]}
              />
              <View style={styles.rowTopSm}>
                <Pill label="Check" tone="primary" disabled={!typed.trim()} onPress={() => submit(typed)} />
              </View>
            </>
          ) : null}
          {q.answer === 'button' ? (
            <>
              <Text accessibilityLiveRegion="polite" style={[styles.prompt, styles.bigPrompt, { color: t.primary }]}>
                {keyed ? spaced(keyed) : '…'}
              </Text>
              <View style={styles.row}>
                <Pill label="Dot  ." onPress={() => setKeyed(k => k + '.')} />
                <Pill label="Dash  -" onPress={() => setKeyed(k => k + '-')} />
                <Pill label="Delete" disabled={!keyed} onPress={() => setKeyed(k => k.slice(0, -1))} />
                <Pill label="Check" tone="primary" disabled={!keyed} onPress={() => submit(keyed)} />
              </View>
            </>
          ) : null}
        </InfoCard>
      ) : (
        <InfoCard>
          <Text accessibilityLiveRegion="polite" style={[typography.title, { color: ok ? t.success : t.danger }]}>
            {ok ? '✓ Correct!' : '✕ Not quite'}
          </Text>
          <Text style={[typography.body, { color: t.text, marginTop: spacing.xs }]}>
            {q.char} is {spaced(q.morse)}
            {!ok ? `. You answered ${given!.trim() || 'nothing'}.` : '.'}
          </Text>
          <View style={styles.rowTopMd}>
            <Pill label={n >= SESSION_LENGTH ? 'Finish' : 'Next'} tone="primary" onPress={next} />
          </View>
        </InfoCard>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  centerText: { textAlign: 'center' },
  bold: { fontWeight: '700' },
  regular: { fontWeight: '400' },
  levelNumber: { minWidth: 28 },
  rowTopSm: { marginTop: spacing.sm, flexDirection: 'row' },
  rowTopMd: { marginTop: spacing.md, flexDirection: 'row' },
  bigPrompt: { fontSize: 32 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  choice: { borderWidth: 1.5, borderRadius: radius.md, paddingVertical: spacing.md, paddingHorizontal: spacing.md, minWidth: 100, flexGrow: 1, alignItems: 'center' },
  hist: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  prompt: { fontSize: 44, fontWeight: '700', letterSpacing: 4, textAlign: 'center', paddingVertical: spacing.lg },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden', marginTop: spacing.sm },
  fill: { height: 8, borderRadius: radius.pill },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: spacing.md, textAlign: 'center' },
});
