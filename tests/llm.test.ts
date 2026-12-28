import { describe, expect, it } from 'vitest';
import { applyTranslations, llmRequest, llmText, readProvider } from '../src/core/llm.ts';
import type { Line } from '../src/core/index.ts';

const ask = { url: 'https://x', model: 'm', key: 'secret', sys: 'S', user: 'U' };
describe('song translation by a language model', () => {
  it('sends the Gemini key in a header, never in the address', () => {
    const r = llmRequest('gemini', { ...ask, model: 'models/gemini-flash-latest' }), body = JSON.parse(r.init.body);
    expect(r.url).toBe('https://x/models/gemini-flash-latest:generateContent');
    expect(r.init.headers).toMatchObject({ 'x-goog-api-key': 'secret' });
    expect(body.system_instruction.parts[0].text).toBe('S'); expect(body.contents[0].parts[0].text).toBe('U');
    expect(body.generationConfig.responseMimeType).toBe('application/json');
  });
  it('reads every provider and skips thoughts', () => {
    expect(llmText('gemini', { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hm', thought: true }, { text: '[1' }, { text: ']' }] } }] })).toBe('[1]');
    expect(llmText('anthropic', { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '[]' }] })).toBe('[]');
    expect(llmText('openai', { choices: [{ finish_reason: 'stop', message: { content: '[]' } }] })).toBe('[]');
  });
  it('refuses a cut or blocked reply', () => {
    expect(() => llmText('gemini', { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '[' }] } }] })).toThrow('оборвался');
    expect(() => llmText('anthropic', { stop_reason: 'max_tokens', content: [{ text: '[' }] })).toThrow('оборвался');
    expect(() => llmText('openai', { choices: [{ finish_reason: 'length', message: { content: '[' } }] })).toThrow('оборвался');
    expect(() => llmText('gemini', { promptFeedback: { blockReason: 'SAFETY' } })).toThrow('SAFETY');
  });
  it('writes lines and backings and keeps the timing of unchanged text', () => {
    const w = [{ a: 0, b: 1 }];
    const lines = [{ t: 0, end: 1, text: 'a', tr: 'а', bg: { text: 'b', tr: 'б' }, sync: { tr: w, bg: w, orig: w } }, { t: 1, end: 2, text: 'c', tr: 'в' }] as Line[];
    expect(applyTranslations(lines, [{ i: 0, tr: ' а ', bg: 'новый' }, { i: 1, bg: 'нет бэка' }, { i: 9, tr: 'x' }])).toBe(1);
    expect(lines[0]).toMatchObject({ tr: 'а', bg: { tr: 'новый' }, sync: { tr: w, orig: w } }); expect(lines[0].sync!.bg).toBeUndefined();
    expect(lines[1].tr).toBe('в'); expect(lines[1].bg).toBeUndefined();
  });
  it('defaults to Gemini and keeps a saved provider', () => { expect(readProvider(undefined)).toBe('gemini'); expect(readProvider('openai')).toBe('openai'); });
});
