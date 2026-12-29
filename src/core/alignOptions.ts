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

/** `backend` is the device that will run: "balanced" takes the best measured models for it, "cpu" the light ones. */
export function alignPresetOptions(preset: AlignPreset, lang: string, backend = ''): AlignOptions {
  if (preset === 'maximum') return { ...recommendedAlignOptions('cuda', lang), asr: 'large-v3', locateLines: true, passes: 3 };
  return recommendedAlignOptions(preset === 'balanced' ? backend : 'cpu', lang);
}

/** Without an NVIDIA card "balanced" and "cpu" are the same set; it is called balanced. */
export function alignPresetMatch(value: AlignOptions, lang: string, backend = ''): AlignPreset | null {
  const equal = (preset: AlignPreset) => {
    const expected = alignPresetOptions(preset, lang, backend);
    return (Object.keys(expected) as (keyof AlignOptions)[]).every(key => value[key] === expected[key]);
  };
  return (['maximum', 'balanced', 'cpu'] as const).find(equal) ?? null;
}
