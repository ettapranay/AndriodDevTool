import React, { useState } from 'react';
import { Screen } from '../../../components/Screen';
import { SubTabs } from '../../../components/SubTabs';
import { LearnPanel } from './LearnPanel';
import { ReferencePanel } from './ReferencePanel';
import { SendPanel } from './SendPanel';
import { TranslatePanel } from './TranslatePanel';

type Tab = 'translate' | 'send' | 'learn' | 'codes';
const TABS: { key: Tab; label: string }[] = [
  { key: 'translate', label: 'Translate' },
  { key: 'send', label: 'Send' },
  { key: 'learn', label: 'Learn' },
  { key: 'codes', label: 'Codes' },
];

/** Morse code: translate both ways and play it, send by hand, practise, and look codes up. */
export function MorseTool({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('translate');
  return (
    <Screen title="Morse code" subtitle="Translate, play, send, learn and look up" onBack={onClose}>
      <SubTabs tabs={TABS} selected={tab} onSelect={setTab} />
      {tab === 'translate' ? <TranslatePanel /> : null}
      {tab === 'send' ? <SendPanel /> : null}
      {tab === 'learn' ? <LearnPanel /> : null}
      {tab === 'codes' ? <ReferencePanel /> : null}
    </Screen>
  );
}
