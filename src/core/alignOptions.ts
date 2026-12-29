import { alignOptions, recommendedModels, type AlignOptions } from './autoAlign.ts';

export type AlignBackend = 'auto' | 'cuda' | 'xpu' | 'dml' | 'cpu';
export type AlignPreset = 'balanced' | 'maximum' | 'cpu';
export interface AlignConfig { version: 1; options: AlignOptions; backend: AlignBackend }
export const alignBackend = (value: unknown): AlignBackend => value === 'cuda' || value === 'xpu' || value === 'dml' || value === 'cpu' ? value : 'auto';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
const options = (value: unknown): AlignOptions => ({ ...alignOptions(record(value)), detectBack: false });

/** Version one adds an installation target; unversioned alignModels contains model choices only. */
export function readAlignConfig(saved: string | null, legacy: string | null): AlignConfig {
  const parse = (text: string | null) => { try { return record(JSON.parse(text || '{}')); } catch { return {}; } };
  const config = parse(saved);
  if (config.version === 1) return { version: 1, options: options(config.options), backend: alignBackend(config.backend) };
  return { version: 1, options: options(config.version == null ? parse(legacy) : {}), backend: 'auto' };
}

export function recommendedAlignOptions(backend: string, lang: string): AlignOptions {
  return { ...alignOptions(), ...recommendedModels(backend, lang), detectBack: false };
}

export function alignPresetOptions(preset: AlignPreset, lang: string): AlignOptions {
  const base = recommendedAlignOptions(preset === 'maximum' ? 'cuda' : '', lang);
  return preset === 'maximum' ? { ...base, sep: 'roformer', asr: 'large-v3', locateLines: true, passes: 3 } : base;
}

/** CPU and balanced have the same models; their explicit installation targets distinguish them. */
export function alignPresetMatch(value: AlignOptions, lang: string, backend: string): AlignPreset | null {
  const equal = (preset: AlignPreset) => {
    const expected = alignPresetOptions(preset,lang);
    return (Object.keys(expected) as (keyof AlignOptions)[]).every(key => value[key] === expected[key]);
  };
  if (equal('maximum')) return 'maximum';
  if (equal('balanced')) return backend === 'cpu' ? 'cpu' : 'balanced';
  return null;
}
