import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import type { TestId } from '../../core/hwtests';
import { useCapabilities } from '../../hooks/useCapabilities';
import { cancelVibration, playEarpieceTone, playTone, setTorch, stopTone, vibrate } from '../../native/hardwareTest';
import { useTestStore } from '../../store/testStore';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';
import { ConfirmBar, TestFrame, TestProps } from './TestFrame';

function Loading({ id, onClose }: { id: 'speaker' | 'earpiece' | 'vibration' | 'flashlight' } & TestProps) {
  return (
    <TestFrame id={id} instructions="Checking this phone's hardware..." onClose={onClose}>
      {null}
    </TestFrame>
  );
}

/** Records "not on this device" once and explains it. */
function Unsupported({ id, what, onClose }: { id: TestId; what: string } & TestProps) {
  const t = useTheme();
  const setResult = useTestStore(s => s.setResult);
  useEffect(() => {
    setResult(id, 'unsupported', what);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <TestFrame id={id} instructions={`${what} The test is recorded as "Not on this device", not as a failure.`} onClose={onClose}>
      <InfoCard>
        <Text style={[typography.body, { color: t.textMuted }]}>Nothing to test here.</Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Back to tests" onPress={onClose} />
        </View>
      </InfoCard>
    </TestFrame>
  );
}
export { Unsupported };

export function SpeakerTest({ onClose }: TestProps) {
  const t = useTheme();
  const caps = useCapabilities();
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => stopTone(), []);

  if (caps === undefined) return <Loading id="speaker" onClose={onClose} />;
  if (caps && !caps.speaker) return <Unsupported id="speaker" what="Android reports no audio output on this device." onClose={onClose} />;

  const play = async (channel: 'left' | 'right' | 'both') => {
    setPlaying(true);
    setError(null);
    const r = await playTone(channel, 440, 1200);
    setPlaying(false);
    if (r.ok) setPlayed(true);
    else setError(r.message ?? 'Could not play the tone.');
  };

  const muted = caps != null && caps.mediaVolumeMax > 0 && caps.mediaVolume === 0;
  return (
    <TestFrame
      id="speaker"
      instructions="Play the tone and listen for a clear, steady note without crackling or distortion. Most phones have one loudspeaker; the left/right tones only differ on stereo phones."
      onClose={onClose}>
      <InfoCard title="Tone">
        {caps ? (
          <MetricRow label="Media volume" value={`${caps.mediaVolume} of ${caps.mediaVolumeMax}`} />
        ) : null}
        {muted ? (
          <Text style={[typography.body, { color: t.warning }]}>
            Media volume is at zero, so you will hear nothing. Raise it with the volume buttons first. This app does not change your volume.
          </Text>
        ) : null}
        {caps?.headphonesConnected ? (
          <Text style={[typography.body, { color: t.warning }]}>
            Headphones or a Bluetooth speaker are connected, so the sound goes there, not to the phone speaker.
          </Text>
        ) : null}
        <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
          <Button label={playing ? 'Playing...' : 'Play tone (440 Hz)'} onPress={() => play('both')} disabled={playing} />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button label="Left only" variant="secondary" onPress={() => play('left')} disabled={playing} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Right only" variant="secondary" onPress={() => play('right')} disabled={playing} />
            </View>
          </View>
        </View>
        {error ? <Text style={[typography.body, { color: t.danger, marginTop: spacing.sm }]}>{error}</Text> : null}
      </InfoCard>
      <ConfirmBar id="speaker" question="Did you hear the tone clearly?" yes="Yes, clear sound" no="No, silent or distorted" onClose={onClose} disabled={!played} />
    </TestFrame>
  );
}

export function EarpieceTest({ onClose }: TestProps) {
  const t = useTheme();
  const caps = useCapabilities();
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(false);
  const [notRouted, setNotRouted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => stopTone(), []);

  if (caps === undefined) return <Loading id="earpiece" onClose={onClose} />;
  if (caps && !caps.earpiece) return <Unsupported id="earpiece" what="Android reports no call earpiece on this device." onClose={onClose} />;

  const play = async () => {
    setPlaying(true);
    setError(null);
    setNotRouted(false);
    const r = await playEarpieceTone(440, 2000);
    setPlaying(false);
    if (r.ok) {
      setPlayed(true);
      setNotRouted(!r.routedToEarpiece);
    } else setError(r.message ?? 'Could not play the tone.');
  };

  return (
    <TestFrame
      id="earpiece"
      instructions="This is the small speaker at the top of the phone that you hold to your ear on calls. Hold the top edge of the phone to your ear, press the button, and listen for a steady, quiet tone."
      onClose={onClose}>
      <InfoCard title="Earpiece tone">
        {caps?.headphonesConnected ? (
          <Text style={[typography.body, { color: t.warning }]}>
            Headphones or a Bluetooth device are connected, so Android may send the sound there instead.
          </Text>
        ) : null}
        <Text style={[typography.body, { color: t.textMuted }]}>
          The tone is quiet on purpose and plays for 2 seconds. It follows your call volume, which this app does not change.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label={playing ? 'Playing...' : 'Play tone in earpiece'} onPress={play} disabled={playing} />
        </View>
        {notRouted ? (
          <Text style={[typography.body, { color: t.warning, marginTop: spacing.sm }]}>
            Android reported it did not use the earpiece for this tone, so you may have heard it from another speaker. If so, answer "No".
          </Text>
        ) : null}
        {error ? <Text style={[typography.body, { color: t.danger, marginTop: spacing.sm }]}>{error}</Text> : null}
      </InfoCard>
      <ConfirmBar id="earpiece" question="Did you hear the tone from the top earpiece?" yes="Yes, from the earpiece" no="No, silent or elsewhere" onClose={onClose} disabled={!played} />
    </TestFrame>
  );
}

export function VibrationTest({ onClose }: TestProps) {
  const t = useTheme();
  const caps = useCapabilities();
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => cancelVibration(), []);

  if (caps === undefined) return <Loading id="vibration" onClose={onClose} />;
  if (caps && !caps.vibrator) return <Unsupported id="vibration" what="Android reports no vibration motor on this device." onClose={onClose} />;

  const run = async (ms: number) => {
    setError(null);
    const r = await vibrate(ms);
    if (r.ok) setTried(true);
    else setError(r.message ?? 'Could not start the vibration.');
  };

  return (
    <TestFrame
      id="vibration"
      instructions="Hold the phone in your hand and press a button. If Do Not Disturb or the system vibration setting is off, Android may skip the vibration."
      onClose={onClose}>
      <InfoCard title="Vibration motor">
        <View style={{ gap: spacing.sm }}>
          <Button label="Short buzz (300 ms)" onPress={() => run(300)} />
          <Button label="Long buzz (1 second)" variant="secondary" onPress={() => run(1000)} />
        </View>
        {error ? <Text style={[typography.body, { color: t.danger, marginTop: spacing.sm }]}>{error}</Text> : null}
      </InfoCard>
      <ConfirmBar id="vibration" question="Did you feel it vibrate?" yes="Yes, I felt it" no="No, nothing" onClose={onClose} disabled={!tried} />
    </TestFrame>
  );
}

export function FlashlightTest({ onClose }: TestProps) {
  const t = useTheme();
  const caps = useCapabilities();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switched, setSwitched] = useState(false);
  const [confirmedBySystem, setConfirmedBySystem] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The torch must never stay on after leaving the test.
  useEffect(() => () => void setTorch(false), []);

  if (caps === undefined) return <Loading id="flashlight" onClose={onClose} />;
  if (caps && !caps.flash) return <Unsupported id="flashlight" what="Android reports no camera flash on this device." onClose={onClose} />;

  const toggle = async () => {
    setBusy(true);
    setError(null);
    const r = await setTorch(!on);
    setBusy(false);
    if (r.ok) {
      setOn(!on);
      if (!on) {
        setSwitched(true);
        setConfirmedBySystem(r.systemConfirmed);
      }
    } else setError(r.message ?? 'Could not switch the flash.');
  };

  return (
    <TestFrame
      id="flashlight"
      instructions="Turn the flashlight on and look at the flash next to the rear camera. It switches off when you leave this test."
      onClose={onClose}>
      <InfoCard title="Flash">
        <Button label={on ? 'Turn flashlight off' : 'Turn flashlight on'} onPress={toggle} disabled={busy} />
        {confirmedBySystem === true ? (
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Android reported the flash switched on. Whether light actually came out is what you confirm below.
          </Text>
        ) : null}
        {confirmedBySystem === false ? (
          <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>
            Android did not report a change of flash state. Look carefully before confirming.
          </Text>
        ) : null}
        {error ? <Text style={[typography.body, { color: t.danger, marginTop: spacing.sm }]}>{error}</Text> : null}
      </InfoCard>
      <ConfirmBar
        id="flashlight"
        question="Did the flash light up?"
        yes="Yes, it lit up"
        no="No light"
        onClose={() => {
          void setTorch(false);
          onClose();
        }}
        disabled={!switched}
      />
    </TestFrame>
  );
}
