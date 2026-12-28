// Talking to a language model about the whole song: request, reply and writing the rows back. No DOM, no network.
import type { Line } from './types.ts';

export type LlmProvider = 'gemini' | 'anthropic' | 'openai';
export const LLM_DEFAULTS: Record<LlmProvider, { url: string; model: string }> = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-flash-latest' },
  anthropic: { url: 'https://api.anthropic.com', model: '' },
  openai: { url: '', model: '' },
};
export const readProvider = (v: unknown): LlmProvider => v === 'anthropic' || v === 'openai' ? v : 'gemini';

const ROWS = { type: 'ARRAY', items: { type: 'OBJECT', properties: { i: { type: 'INTEGER' }, tr: { type: 'STRING' }, bg: { type: 'STRING' } }, required: ['i', 'tr'] } };
export function llmRequest(prov: LlmProvider, { url, model, key, sys, user }: { url: string; model: string; key: string; sys: string; user: string }) {
  const json = { 'content-type': 'application/json' };
  const make = (path: string, headers: Record<string, string>, body: object) => ({ url: url + path, init: { method: 'POST', headers: { ...json, ...headers }, body: JSON.stringify(body) } });
  if (prov === 'gemini') return make(`/models/${encodeURIComponent(model.replace(/^models\//, ''))}:generateContent`, { 'x-goog-api-key': key }, {
    system_instruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: ROWS } });
  if (prov === 'anthropic') return make('/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    { model, max_tokens: 16000, system: sys, messages: [{ role: 'user', content: user }] });
  return make('/chat/completions', key ? { authorization: 'Bearer ' + key } : {}, { model, temperature: 0.4, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] });
}

/** the text of the reply; a reply that was cut short or refused is an error, not half a song */
export function llmText(prov: LlmProvider, j: any): string {
  const c = prov === 'gemini' ? j.candidates?.[0] : prov === 'openai' ? j.choices?.[0] : j;
  const why = String((prov === 'gemini' ? c?.finishReason || j.promptFeedback?.blockReason : prov === 'openai' ? c?.finish_reason : c?.stop_reason) || '');
  if (/^(max_tokens|length)$/i.test(why)) throw new Error('ответ оборвался на лимите длины — возьми другую модель или переведи через MCP');
  const text = prov === 'openai' ? c?.message?.content : ((prov === 'gemini' ? c?.content?.parts : c?.content) as { text?: string; thought?: boolean }[] | undefined)?.filter(p => !p.thought).map(p => p.text || '').join('');
  if (!text || /^(refusal|safety|content_filter)$/i.test(why)) throw new Error('модель не дала перевод' + (why ? ` (${why})` : ''));
  return text;
}

/** writes translations over lines and backing vocals; the word timing of a text that did not change is kept */
export function applyTranslations(lines: Line[], rows: { i: number; tr?: string; bg?: string }[]) {
  let n = 0;
  for (const { i, tr, bg } of rows) {
    const l = lines[i]; if (!l) continue;
    if (tr != null) { const t = String(tr).trim(); if (t !== (l.tr || '')) { l.tr = t; if (l.sync) delete l.sync.tr; } }
    const back = bg != null && l.bg;
    if (back) { const t = String(bg).trim(); if (t !== (back.tr || '')) { back.tr = t; if (l.sync) delete l.sync.bg; } }
    if (tr != null || back) n++;
  }
  return n;
}
