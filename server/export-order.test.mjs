import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

test('MCP lint is read-only and export preserves source row order and names without language suffix', { timeout: 15000 }, async () => {
  const port = 18802, probe = net.createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(port, '127.0.0.1', resolve); });
  await new Promise(resolve => probe.close(resolve));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spicy-export-order-'));
  const project = { v: 1, meta: { artist: 'Sandbox', title: 'Order', lang: 'ru', mode: 'original', md: [{ key: 'songwriter', value: ['Test'] }] }, lines: [
    { t: 30, end: 35, text: 'Поздняя cа', tr: '', sync: { orig: [{ a: 30, b: 32 }, { a: 32, b: 35 }] } },
    { t: 1, end: 11, text: 'Ранняя', tr: '', sync: { orig: [{ a: 1, b: 11 }] } },
  ] };
  fs.writeFileSync(path.join(dir, 'spicy-project.json'), JSON.stringify({ rev: 1, by: 'test', project }));
  const child = spawn(process.execPath, ['server/index.ts'], { cwd: process.cwd(), windowsHide: true, env: { ...process.env, SPICY_PORT: String(port), SPICY_DIR: dir } });
  const pending = new Map(); let id = 0;
  const reader = createInterface({ input: child.stdout });
  reader.on('line', line => { const data = JSON.parse(line); pending.get(data.id)?.(data); });
  const call = async name => {
    const next = ++id;
    const response = new Promise(resolve => pending.set(next, resolve));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: next, method: 'tools/call', params: { name, arguments: { include_text: true } } }) + '\n');
    const answer = await response; pending.delete(next);
    assert.equal(answer.result.isError, undefined);
    return JSON.parse(answer.result.content[0].text);
  };
  try {
    const qa = await call('qa_check');
    assert.ok(qa.items.some(x => x.msg.includes('русские и английские') && x.fixes?.length));
    assert.ok(!qa.items.some(x => x.msg.startsWith('начинается раньше конца строки')));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'spicy-project.json'), 'utf8')).project, project);
    const exported = await call('export_ttml');
    assert.equal(path.basename(exported.path), 'Sandbox - Order.ttml');
    assert.ok(exported.ttml.indexOf('Поздняя') < exported.ttml.indexOf('Ранняя'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'spicy-project.json'), 'utf8')).project.lines, project.lines);
  } finally { reader.close(); child.stdin.end(); child.kill(); }
});
