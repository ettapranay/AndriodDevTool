export type HardwareTab = 'cpu' | 'battery' | 'memory' | 'network' | 'display' | 'camera';

export const HARDWARE_TABS: { key: HardwareTab; label: string }[] = [
  { key: 'cpu', label: 'CPU' },
  { key: 'battery', label: 'Battery' },
  { key: 'memory', label: 'Memory' },
  { key: 'network', label: 'Network' },
  { key: 'display', label: 'Display' },
  { key: 'camera', label: 'Camera' },
];

export const isHardwareTab = (id: string): id is HardwareTab => HARDWARE_TABS.some(t => t.key === id);
