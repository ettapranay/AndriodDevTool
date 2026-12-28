import NativeCpuInfo from './NativeCpuInfo';

export type CoreStatic = {
  index: number;
  minKhz: number | null;
  maxKhz: number | null;
  governor: string | null;
  relatedCpus: string | null;
  availableKhz: number[];
  implementer: string | null;
  part: string | null;
};

export type CpuStatic = {
  cores: CoreStatic[];
  features: string[];
  supportedAbis: string[];
  is64Bit: boolean;
  cpuinfoReadable: boolean;
};

export type CoreSample = { index: number; curKhz: number | null; idleUs: number | null };

export type ThermalStatus =
  | 'none'
  | 'light'
  | 'moderate'
  | 'severe'
  | 'critical'
  | 'emergency'
  | 'shutdown';

export type CpuSample = {
  timestampUs: number;
  cores: CoreSample[];
  thermalStatus: ThermalStatus | null;
  thermalHeadroom: number | null;
};

export const getCpuStatic = () => NativeCpuInfo.getStaticInfo() as Promise<CpuStatic>;
export const getCpuSample = () => NativeCpuInfo.getSample() as Promise<CpuSample>;
