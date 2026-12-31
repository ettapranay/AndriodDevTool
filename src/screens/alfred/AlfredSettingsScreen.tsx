import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ConfirmationDialog } from '../../components/ConfirmationDialog';
import { ACTIVATION_OPTIONS } from '../../core/alfred/activation';
import { MAX_RATE, MIN_RATE } from '../../core/alfred/types';
import type { useAlfred } from '../../hooks/useAlfred';
import { getReminderStatus, openNotificationSettings, ReminderStatus } from '../../native/alfredReminders';
import { ensureNotifications } from '../../hooks/alfredRuntime';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { useAlfredChat, useAlfredSettings } from '../../store/alfredStores';
import { useScreenMargin } from '../../theme/responsive';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';
import { ChoiceChip, Field, Stepper, SwitchRow } from './ui';

type Alfred = ReturnType<typeof useAlfred>;

const round = (n: number, step: number) => Math.round(n / step) * step;

/** Alfred's own settings. Everything here is saved on this phone only. */
export function AlfredSettingsScreen({ alfred }: { alfred: Alfred }) {
  const t = useTheme();
  const { settings, update, customCategories, addCategory, removeCategory } = useAlfredSettings();
  const messageCount = useAlfredChat(s => s.messages.length);
  const { voice } = alfred;
  const margin = useScreenMargin();
  const [confirmClear, setConfirmClear] = useState(false);
  const [category, setCategory] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const [rem, setRem] = useState<ReminderStatus | null>(null);
  const [voices, setVoices] = useState<{ name: string; language: string }[] | null>(null);
  const pickVoices = async () => {
    await voice.testVoice(); // starts the engine so its installed voices can be listed
    const r = await voice.getVoices();
    setVoices(r.voices);
  };

  useEffect(() => {
    voice.loadLanguages();
    getReminderStatus().then(setRem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const langs = voice.languages ?? [];
  const status = voice.status;

  const clearHistory = () => setConfirmClear(true);

  return (
    <>
    <ScrollView contentContainerStyle={[styles.body, margin]} keyboardShouldPersistTaps="handled">
      <InfoCard title="Voice and speech">
        <SwitchRow label="Spoken answers" hint="Off = text only" value={settings.voiceResponses} onChange={v => update({ voiceResponses: v })} />
        <SwitchRow label="Speak every answer" hint="Otherwise Alfred only types its answers" value={settings.autoSpeak} onChange={v => update({ autoSpeak: v })} />
        <SwitchRow label="Send spoken words straight away" hint="Off: the words appear in the message box first so you can check or edit them" value={settings.autoSendVoice} onChange={v => update({ autoSendVoice: v })} />
        <Stepper
          label="Speech speed"
          text={`${settings.speechRate.toFixed(2)}×`}
          canDec={settings.speechRate > MIN_RATE}
          canInc={settings.speechRate < MAX_RATE}
          onDec={() => update({ speechRate: round(settings.speechRate - 0.25, 0.25) })}
          onInc={() => update({ speechRate: round(settings.speechRate + 0.25, 0.25) })}
        />
        <Stepper
          label="Speech volume"
          text={`${Math.round(settings.speechVolume * 100)}%`}
          canDec={settings.speechVolume > 0}
          canInc={settings.speechVolume < 1}
          onDec={() => update({ speechVolume: round(settings.speechVolume - 0.1, 0.1) })}
          onInc={() => update({ speechVolume: round(settings.speechVolume + 0.1, 0.1) })}
        />
        <Text style={[typography.label, { color: t.textMuted }]}>Speech volume works with your phone's media volume. Alfred uses the voice of the Text-to-Speech engine installed on this phone.</Text>
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <Button label="Test the voice" variant="secondary" onPress={voice.testVoice} />
          {voice.speaking ? <Button label="Stop speaking" variant="secondary" onPress={voice.stopSpeaking} /> : null}
          <Button label="Choose an offline voice" variant="secondary" onPress={pickVoices} />
        </View>
        {voices ? (
          voices.length ? (
            <View style={[styles.wrap, { marginTop: spacing.sm }]}>
              <ChoiceChip label="Phone default" selected={settings.voiceName == null} onPress={() => update({ voiceName: null })} />
              {voices.slice(0, 24).map(v => (
                <ChoiceChip
                  key={v.name}
                  label={`${v.language} · ${v.name.slice(0, 18)}`}
                  selected={settings.voiceName === v.name}
                  onPress={async () => {
                    if (await voice.setVoice(v.name)) update({ voiceName: v.name });
                  }}
                />
              ))}
            </View>
          ) : (
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>This phone's Text-to-Speech engine does not list any installed offline voices, so voice selection is not available. Alfred uses its default voice.</Text>
          )
        ) : null}
        {voice.offlineVoice === false ? (
          <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>The current Text-to-Speech voice may need the internet. Install an offline voice for your language in Android's Text-to-speech settings.</Text>
        ) : null}
      </InfoCard>

      <InfoCard title="Voice input language">
        <Text style={[typography.body, { color: t.text, marginBottom: spacing.sm }]}>
          {langs.length
            ? "These are the languages your phone's speech recognition service reports."
            : "Your phone's speech recognition service did not list its languages, so Alfred uses the phone's default language."}
        </Text>
        <View style={styles.wrap}>
          <ChoiceChip label="Phone default" selected={settings.voiceLanguage == null} onPress={() => update({ voiceLanguage: null })} />
          {langs.slice(0, 24).map(l => (
            <ChoiceChip key={l} label={l} selected={settings.voiceLanguage === l} onPress={() => update({ voiceLanguage: l })} />
          ))}
        </View>
      </InfoCard>

      <InfoCard title="Actions and reminders">
        <SwitchRow label="Ask before phone controls" hint="For example before switching the flashlight. Deleting always asks." value={settings.confirmPhoneControls} onChange={v => update({ confirmPhoneControls: v })} />
        <SwitchRow label="Task notifications" hint="Set an Android reminder for tasks that have a date and time" value={settings.taskNotifications} onChange={v => update({ taskNotifications: v })} />
        {rem ? (
          <Text style={[typography.label, { color: t.textMuted }]}>
            {rem.notificationsEnabled && !rem.channelBlocked ? 'Android is allowing notifications for this app.' : 'Android is not allowing notifications for this app, so reminders are saved but may not appear.'}
          </Text>
        ) : null}
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {rem && rem.permissionRequired && !rem.permissionGranted ? (
            <Button
              label="Allow notifications"
              variant="secondary"
              onPress={async () => {
                await ensureNotifications();
                setRem(await getReminderStatus());
              }}
            />
          ) : null}
          <Button label="Open notification settings" variant="secondary" onPress={() => openNotificationSettings()} />
        </View>
      </InfoCard>

      <InfoCard title="Task categories">
        <Text style={[typography.body, { color: t.text, marginBottom: spacing.sm }]}>Built in: Personal, Work, Health and fitness, Shopping, Study, Finance, Home, Other. Add your own below.</Text>
        <View style={styles.wrap}>
          {customCategories.map(c => (
            <ChoiceChip key={c} label={`${c}  ✕`} selected onPress={() => removeCategory(c)} />
          ))}
        </View>
        <Field label="New category" value={category} onChangeText={v => { setCategory(v); setCatError(null); }} placeholder="For example: Garden" maxLength={40} />
        {catError ? <Text style={[typography.label, { color: t.danger }]}>{catError}</Text> : null}
        <View style={{ marginTop: spacing.sm }}>
          <Button
            label="Add category"
            variant="secondary"
            onPress={() => {
              if (addCategory(category)) setCategory('');
              else setCatError('That name is empty, already used, or you have reached the limit of 20.');
            }}
          />
        </View>
      </InfoCard>

      <InfoCard title="Status">
        <MetricRow label="Speech recognition" value={!voice.statusRead ? 'Checking…' : status?.recognitionAvailable ? 'Available' : 'Not installed on this phone'} />
        <MetricRow label="Offline (on-device) recognition" value={!voice.statusRead ? 'Checking…' : status?.offlineReady ? 'Reported available. Not yet verified by a spoken test.' : 'Unavailable: voice input is off, typing works'} />
        <MetricRow label="Microphone permission" value={voice.mic === 'granted' ? 'Allowed' : voice.mic === 'blocked' ? 'Blocked in Android settings' : voice.mic === 'denied' ? 'Not allowed' : 'Asked when you tap the microphone'} />
        <MetricRow label="Spoken answers (Text-to-Speech)" value={voice.speechState === 'ready' ? 'Ready' : voice.speechState === 'unavailable' ? 'No engine installed' : voice.speechState === 'failed' ? 'Did not start' : 'Starts when Alfred first speaks'} />
        {voice.mic === 'blocked' ? <View style={{ marginTop: spacing.sm }}><Button label="Open app settings" variant="secondary" onPress={voice.openSettings} /></View> : null}
      </InfoCard>

      <InfoCard title="Ways to open Alfred">
        {ACTIVATION_OPTIONS.map(o => (
          <View key={o.id} style={{ marginBottom: spacing.sm }}>
            <Text style={[typography.heading, { color: t.text }]}>{o.name}{o.supported ? '' : ' (not available)'}</Text>
            <Text style={[typography.body, { color: t.textMuted }]}>{o.how}</Text>
          </View>
        ))}
        <Text style={[typography.label, { color: t.textMuted }]}>Alfred listens only after you tap the microphone, never in the background, and everything works offline.</Text>
      </InfoCard>

      <InfoCard title="Your data">
        <Text style={[typography.body, { color: t.text, marginBottom: spacing.md }]}>
          Messages: {messageCount} saved (the newest 200 are kept). Tasks, notes and reminders are never removed to make room. Alfred stores no audio.
        </Text>
        <Button label="Clear conversation history" variant="danger" onPress={clearHistory} disabled={messageCount === 0} />
      </InfoCard>
    </ScrollView>
    <ConfirmationDialog
      visible={confirmClear}
      title="Clear conversation history?"
      message="This removes the saved messages with Alfred. Your tasks, notes and reminders are not affected."
      confirmLabel="Clear history"
      destructive
      onConfirm={() => {
        setConfirmClear(false);
        useAlfredChat.getState().clear();
      }}
      onCancel={() => setConfirmClear(false)}
    />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  body: { paddingVertical: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
});
