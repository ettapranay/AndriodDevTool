import React from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { Screen } from '../../components/Screen';
import { TestId, TESTS } from '../../core/hwtests';
import { useTestStore } from '../../store/testStore';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';

export type TestProps = { onClose: () => void };

/** Shared layout for the non-fullscreen tests: title, instructions, body, then result buttons. */
export function TestFrame({
  id,
  instructions,
  onClose,
  children,
}: {
  id: TestId;
  instructions: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useTheme();
  const def = TESTS.find(x => x.id === id)!;
  return (
    <Screen title={def.title} subtitle={def.summary} onBack={onClose}>
      <InfoCard>
        <Text style={[typography.body, { color: t.text }]}>{instructions}</Text>
      </InfoCard>
      {children}
    </Screen>
  );
}

/** "Did it work?" buttons for tests the app cannot verify itself. Saves the answer and closes. */
export function ConfirmBar({
  id,
  question,
  yes = 'Yes, it worked',
  no = "No, it didn't",
  onClose,
  disabled,
}: {
  id: TestId;
  question: string;
  yes?: string;
  no?: string;
  onClose: () => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  const setResult = useTestStore(s => s.setResult);
  return (
    <InfoCard title={question}>
      <View style={{ gap: spacing.sm }}>
        <Button
          label={yes}
          disabled={disabled}
          onPress={() => {
            setResult(id, 'confirmed', 'Confirmed by you');
            onClose();
          }}
        />
        <Button
          label={no}
          variant="danger"
          disabled={disabled}
          onPress={() => {
            setResult(id, 'failed', 'Reported as not working');
            onClose();
          }}
        />
      </View>
      <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
        The app cannot measure this itself, so your answer is recorded as "Confirmed by you", not as a verified pass.
      </Text>
    </InfoCard>
  );
}

/** Shown by measured tests: live status plus the manual "failed" button. */
export function MeasuredResult({
  id,
  passed,
  detail,
  onClose,
}: {
  id: TestId;
  passed: boolean;
  detail: string;
  onClose: () => void;
}) {
  const t = useTheme();
  const setResult = useTestStore(s => s.setResult);
  return (
    <InfoCard title={passed ? 'Passed' : 'In progress'}>
      <Text style={[typography.body, { color: passed ? t.success : t.textMuted }]}>{detail}</Text>
      <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
        {passed ? (
          <Button label="Done" onPress={onClose} />
        ) : (
          <Button
            label="Mark as not working"
            variant="danger"
            onPress={() => {
              setResult(id, 'failed', 'No valid reading during the test');
              onClose();
            }}
          />
        )}
      </View>
    </InfoCard>
  );
}

/** Saves `passed` once when the condition first becomes true. */
export function usePassOnce(id: TestId, passed: boolean, detail: string) {
  const setResult = useTestStore(s => s.setResult);
  const done = React.useRef(false);
  React.useEffect(() => {
    if (passed && !done.current) {
      done.current = true;
      setResult(id, 'passed', detail);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passed]);
}
