import React, { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { Screen } from '../components/Screen';
import { SubTabs } from '../components/SubTabs';
import { BatteryTab } from './hardware/BatteryTab';
import { CameraTab } from './hardware/CameraTab';
import { CpuTab } from './hardware/CpuTab';
import { DisplayTab } from './hardware/DisplayTab';
import { MemoryTab } from './hardware/MemoryTab';
import { NetworkTab } from './hardware/NetworkTab';
import { HARDWARE_TABS as TABS, HardwareTab, isHardwareTab } from './hardware/hardwareTabs';
import { useMenuStore } from '../store/menuStore';

export function HardwareScreen() {
  const [tab, setTab] = useState<HardwareTab>('cpu');
  const focused = useIsFocused(); // stop sampling when another bottom tab is showing
  const intent = useMenuStore(s => s.intent);
  const clearIntent = useMenuStore(s => s.clearIntent);
  useEffect(() => {
    if (intent?.kind === 'hardware') {
      if (isHardwareTab(intent.id)) setTab(intent.id);
      clearIntent();
    }
  }, [intent, clearIntent]);

  return (
    <Screen title="Hardware" subtitle="Real readings from this device">
      <SubTabs tabs={TABS} selected={tab} onSelect={setTab} />
      {tab === 'cpu' && <CpuTab active={focused} />}
      {tab === 'battery' && <BatteryTab active={focused} />}
      {tab === 'memory' && <MemoryTab active={focused} />}
      {tab === 'network' && <NetworkTab active={focused} />}
      {tab === 'display' && <DisplayTab active={focused} />}
      {tab === 'camera' && <CameraTab active={focused} />}
    </Screen>
  );
}
