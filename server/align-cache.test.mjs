// Standalone isolated HTTP regression: node --test server/align-cache.test.mjs
// Uses only port 18788, a temporary data directory and a fake ML runner. Requires ffmpeg on PATH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';

const port = 18788, base = `http://127.0.0.1:${port}`;
function wav(seconds = 1) {
  const sr = 8000, samples = Math.round(sr * seconds), b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40); return b;
}
async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(port, '127.0.0.1', resolve); });
  await new Promise(resolve => probe.close(resolve));
}
async function request(url, method = 'GET', body) {
  const response = await fetch(base + url, { method, body });
  const data = await response.json(); return { status: response.status, data };
}
async function ready(child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('sandbox exited before ready');
    try { const r = await fetch(base + '/api/version'); if (r.ok) return; } catch {}
    await delay(30);
  }
  throw new Error('sandbox did not start');
}
async function finished() {
  for (let i = 0; i < 100; i++) {
    const { data } = await request('/api/align');
    if (!data.running) { assert.equal(data.error, ''); return data; }
    await delay(30);
  }
  throw new Error('fake runner did not finish');
}

test('durable hash cache, isolated operations, RX import and conflict safety', { timeout: 30000 }, async () => {
  await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spicy-align-cache-'));
  const fake = path.join(tmp, 'fake'); fs.mkdirSync(fake);
  // Node accepts the fake .py entry as JS. No Python/model/package installation is involved.
  fs.writeFileSync(path.join(fake, 'align.py'), `
    const fs = require('node:fs'), path = require('node:path');
    const args = process.argv.slice(2), out = args[args.indexOf('-o') + 1];
    const detectOnly = args.includes('--detect-only');
    if (detectOnly && (!args.includes('--detect-back') || args.includes('--vocal-file') || args.includes('--transcribe'))) process.exit(10);
    const onMix = args.includes('--no-separation');
    if (!args.includes('--separate-only') && !args.includes('--vocal-file') && !detectOnly && !onMix) process.exit(8);
    let vocal = args.includes('--vocal-file') ? args[args.indexOf('--vocal-file') + 1] : '';
    if (!vocal && !onMix) {
      const stems = args.includes('--stems-dir') ? args[args.indexOf('--stems-dir') + 1] : out.replace(/\\.json$/, '.stems');
      fs.mkdirSync(stems, {recursive:true});
      const requested = args[args.indexOf('--sep')+1], source = ['roformer', 'kim-vocal-2'].includes(requested) ? requested : 'htdemucs';
      vocal = path.join(stems, source === 'htdemucs' ? 'vocals.wav' : 'vocals-' + source + '.wav');
      const model = source === 'roformer' ? 'vocals_mel_band_roformer.ckpt' : source === 'kim-vocal-2' ? 'Kim_Vocal_2.onnx' : 'htdemucs';
      let committed = false;
      try { const marker = JSON.parse(fs.readFileSync(vocal + '.json', 'utf8')); committed = fs.statSync(vocal).size > 0 && marker.source === source && marker.model === model; } catch {}
      if (!committed) {
        fs.copyFileSync(args[0], vocal);
        fs.writeFileSync(vocal + '.json', JSON.stringify({source, model}));
        fs.appendFileSync(path.join(__dirname, 'extractions.log'), source + '\\n');
      }
    }
    fs.appendFileSync(path.join(__dirname, 'runs.log'), JSON.stringify(args) + '\\n');
    const project = JSON.parse(fs.readFileSync(args[1], 'utf8'));
    if (detectOnly) project.backingCandidates = [{t:.2,end:.8,text:'',tr:'',bg:{text:'review echo',tr:''},sync:{bgo:[{a:.2,b:.5,g:1},{a:.5,b:.8,g:1}]}}];
    if (args.includes('--transcribe')) {
      if (!args.includes('--vocal-file') || args.includes('--detect-back') || project.lines.length) process.exit(9);
      project.lines = [{t:0, end:1, text:'recognized words', tr:'', sync:{orig:[{a:0,b:.5,g:1},{a:.5,b:1,g:1}]}}];
    }
    const passes = args.includes('--passes') ? Number(args[args.indexOf('--passes') + 1]) : 1;
    console.log(JSON.stringify({plan: detectOnly ? ['demucs','karaoke','backing'] : args.includes('--separate-only') ? ['demucs'] : args.includes('--transcribe') ? ['transcribe', 'align'] : passes > 1 ? ['locate','align','recover'] : ['align']}));
    if (passes > 1) console.log(JSON.stringify({stage:detectOnly?'backing':'recover',track:detectOnly?'bgo':'orig',pass:passes,passTotal:passes,done:0,total:0,attempted:0,resolved:0,unresolved:project.lines.length,candidates:detectOnly?project.backingCandidates.length:0}));
    setTimeout(() => { fs.writeFileSync(out, JSON.stringify(project)); console.log(JSON.stringify({done:true, out, vocals:vocal})); }, 250);
  `);
  let child;
  const start = async () => {
    child = spawn(process.execPath, ['server/index.ts', '--http'], { cwd: process.cwd(), stdio: 'ignore', env: { ...process.env, SPICY_PORT: String(port), SPICY_DIR: path.join(tmp, 'data'), SPICY_ALIGN_DIR: fake, SPICY_ALIGN_PY: process.execPath } });
    await ready(child);
  };
  const stop = async () => { if (child && child.exitCode === null) { const closed = new Promise(resolve => child.once('exit', resolve)); child.kill(); await closed; } };
  try {
    await start();
    const original = wav(), key = createHash('sha256').update(original).digest('hex');
    let r = await request('/api/align/audio?ext=wav', 'POST', original);
    assert.deepEqual(r.data, { ok: true, bytes: original.length, audioKey: key, vocals: false });
    const project = { lines: [{ t: 0, end: 1, text: 'existing words', tr: 'unchanged translation' }], meta: { title: 'unchanged' }, backingCandidates: [{ text: 'keep' }] };
    const emptyProject = { lines: [], meta: { title: 'no lyrics', artist: 'preserve me' }, warnings: ['keep'], backingCandidates: [] };
    r = await request('/api/align?operation=words', 'POST', JSON.stringify(project)); assert.equal(r.status, 409);
    assert.equal((await request('/api/align?operation=words&voice=mix&aligner=w2v', 'POST', JSON.stringify(project))).status, 409, 'only the lyrics aligner may use the full mix');
    assert.equal((await request('/api/align?operation=words&voice=mix&aligner=song', 'POST', JSON.stringify(project))).status, 200);
    assert.equal((await finished()).vocals, false, 'a run on the mix leaves no vocal');
    const mixArgs = JSON.parse(fs.readFileSync(path.join(fake, 'runs.log'), 'utf8').trim().split('\n').at(-1));
    assert.ok(mixArgs.includes('--no-separation') && !mixArgs.includes('--vocal-file'));
    fs.rmSync(path.join(fake, 'runs.log'));
    assert.equal((await request('/api/align?operation=transcribe', 'POST', JSON.stringify(emptyProject))).status, 409);
    r = await request('/api/align?operation=separate', 'POST', JSON.stringify(project)); assert.equal(r.status, 200);
    const separateRun = r.data.runId; assert.match(separateRun, /^[a-f0-9-]{36}$/);
    assert.equal((await request('/api/align')).data.runId, separateRun);
    assert.equal((await request('/api/align/audio', 'POST', wav(2))).status, 409);
    assert.equal((await request('/api/align/vocals?audioKey=' + key, 'POST', original)).status, 409);
    let status = await finished(); assert.deepEqual(status.result, project); assert.equal(status.operation, 'separate');
    assert.equal(status.vocalSource, 'htdemucs'); assert.equal(status.audioKey, key);
    assert.equal((await request('/api/align/audio', 'POST', original)).data.vocals, true);
    assert.equal((await request('/api/align')).data.runId, '', 'audio reupload resets result ownership');
    assert.equal((await request('/api/align?sep=roformer')).data.vocals, false);
    assert.equal((await request('/api/align?operation=words&sep=roformer', 'POST', JSON.stringify(project))).status, 409);
    await stop(); await start();
    assert.equal((await request('/api/align/audio', 'POST', original)).data.vocals, true, 'reupload after restart restores stem');
    assert.equal((await request('/api/align?operation=words&transcribe=1', 'POST', JSON.stringify(project))).status, 400);
    assert.equal((await request('/api/align?operation=words&detectBack=1', 'POST', JSON.stringify(project))).status, 400);
    assert.equal((await request('/api/align?operation=words', 'POST', JSON.stringify({ lines: [] }))).status, 400);
    r = await request('/api/align?operation=words', 'POST', JSON.stringify(project)); assert.equal(r.status, 200);
    assert.notEqual(r.data.runId, separateRun, 'each accepted run has unique ownership');
    status = await finished(); assert.equal(status.runId, r.data.runId); assert.deepEqual(status.result, project); assert.equal(status.operation, 'words');
    const liveProject = (await request('/api/project')).data;
    const extractionLog = path.join(fake, 'extractions.log'), runsLog = path.join(fake, 'runs.log');
    const beforeTranscribe = fs.readFileSync(extractionLog, 'utf8');
    const runsBeforeRejects = fs.readFileSync(runsLog, 'utf8');
    assert.equal((await request('/api/align?operation=transcribe', 'POST', JSON.stringify(project))).status, 409);
    assert.equal((await request('/api/align?operation=transcribe&detectBack=1', 'POST', JSON.stringify(emptyProject))).status, 400);
    assert.equal((await request('/api/align?operation=transcribe&audioKey=' + '0'.repeat(64), 'POST', JSON.stringify(emptyProject))).status, 409);
    assert.equal(fs.readFileSync(runsLog, 'utf8'), runsBeforeRejects, 'rejected requests never start ML');
    r = await request('/api/align?operation=transcribe&audioKey=' + key, 'POST', JSON.stringify(emptyProject));
    assert.equal(r.status, 200); assert.notEqual(r.data.runId, status.runId);
    assert.equal((await request('/api/align')).data.runId, r.data.runId);
    assert.equal((await request('/api/align?operation=words', 'POST', JSON.stringify(project))).status, 409);
    status = await finished();
    assert.equal(status.runId, r.data.runId); assert.equal(status.operation, 'transcribe');
    assert.deepEqual(status.plan, ['transcribe', 'align']);
    assert.deepEqual({ ...status.result, lines: [] }, emptyProject, 'metadata and review fields survive recognition');
    assert.equal(status.result.lines[0].text, 'recognized words');
    assert.ok(status.result.lines[0].sync.orig.every(w => w.g === 1), 'recognized timings are draft');
    assert.deepEqual((await request('/api/project')).data, liveProject, 'result never overwrites live project');
    const cachedArgs = JSON.parse(fs.readFileSync(runsLog, 'utf8').trim().split('\n').at(-1));
    assert.ok(cachedArgs.includes('--transcribe'));
    const cachedVocalPath = cachedArgs[cachedArgs.indexOf('--vocal-file') + 1];
    assert.equal(cachedVocalPath, path.join(tmp, 'data', 'align', 'cache', key, 'htdemucs', 'out.spicy.stems', 'vocals.wav'));
    assert.deepEqual(fs.readFileSync(cachedVocalPath), original);
    assert.equal(fs.readFileSync(extractionLog, 'utf8'), beforeTranscribe, 'transcribe never separates');
    // Only committed, identity-matching markers may advertise a generated stem.
    const cache = path.join(tmp, 'data', 'align', 'cache', key), roformer = path.join(cache, 'roformer', 'out.spicy.stems');
    fs.mkdirSync(roformer, { recursive: true });
    const direct = path.join(roformer, 'vocals-roformer.wav'), fallback = path.join(roformer, 'vocals.wav');
    fs.writeFileSync(direct, original);
    assert.equal((await request('/api/align?sep=roformer')).data.vocals, false, 'unmarked stem is not committed');
    fs.writeFileSync(direct + '.json', '{broken');
    assert.equal((await request('/api/align?sep=roformer')).data.vocals, false, 'broken marker rejected');
    fs.writeFileSync(direct + '.json', JSON.stringify({source: 'roformer', model: 'wrong-model'}));
    assert.equal((await request('/api/align?sep=roformer')).data.vocals, false, 'wrong model rejected');
    fs.writeFileSync(direct + '.json', JSON.stringify({source: 'roformer', model: 'vocals_mel_band_roformer.ckpt'}));
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'roformer');
    fs.writeFileSync(direct + '.json', JSON.stringify({source: 'htdemucs', model: 'htdemucs'}));
    assert.equal((await request('/api/align?sep=roformer')).data.vocals, false, 'wrong source rejected');
    fs.writeFileSync(fallback, original);
    assert.equal((await request('/api/align?sep=roformer')).data.vocals, false, 'fallback also requires marker');
    fs.writeFileSync(fallback + '.json', JSON.stringify({source: 'htdemucs', model: 'htdemucs'}));
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'htdemucs', 'fallback reports actual source');
    const kim = path.join(cache, 'kim-vocal-2', 'out.spicy.stems'); fs.mkdirSync(kim, { recursive: true });
    const kimVocal = path.join(kim, 'vocals-kim-vocal-2.wav'); fs.writeFileSync(kimVocal, original);
    assert.equal((await request('/api/align?sep=kim-vocal-2')).data.vocals, false, 'unmarked Kim Vocal 2 stem is not committed');
    fs.writeFileSync(kimVocal + '.json', JSON.stringify({source: 'kim-vocal-2', model: 'wrong-model'}));
    assert.equal((await request('/api/align?sep=kim-vocal-2')).data.vocals, false, 'wrong Kim Vocal 2 model rejected');
    fs.writeFileSync(kimVocal + '.json', JSON.stringify({source: 'kim-vocal-2', model: 'Kim_Vocal_2.onnx'}));
    assert.equal((await request('/api/align?sep=kim-vocal-2')).data.vocalSource, 'kim-vocal-2');
    const count = fs.readFileSync(path.join(fake, 'extractions.log'), 'utf8');
    assert.equal((await request('/api/align?operation=words&sep=roformer', 'POST', JSON.stringify(project))).status, 200);
    status = await finished(); assert.equal(status.vocalSource, 'htdemucs');
    assert.equal(fs.readFileSync(path.join(fake, 'extractions.log'), 'utf8'), count, 'words reused fallback without separation');
    await stop(); await start();
    assert.equal((await request('/api/align/audio?sep=roformer', 'POST', original)).data.vocals, true);
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'htdemucs', 'fallback survives restart');
    r = await request('/api/align/vocals?audioKey=' + key, 'POST', original); assert.equal(r.status, 200); assert.equal(r.data.vocalSource, 'imported');
    const importMarker = path.join(cache, 'imported.json'), importMeta = fs.readFileSync(importMarker, 'utf8');
    fs.renameSync(importMarker, importMarker + '.hold');
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'htdemucs', 'imported WAV without marker is ignored');
    fs.writeFileSync(importMarker, '{broken');
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'htdemucs', 'malformed import marker is ignored');
    fs.writeFileSync(importMarker, JSON.stringify({source: 'roformer'}));
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'htdemucs', 'wrong imported identity is ignored');
    fs.writeFileSync(importMarker, importMeta);
    const importFile = path.join(cache, 'imported.wav'); fs.renameSync(importFile, importFile + '.hold');
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'htdemucs', 'marker without WAV is ignored');
    fs.renameSync(importFile + '.hold', importFile);
    const getVocal = async () => {
      const response = await fetch(base + '/api/align/vocals?audioKey=' + key + '&sep=roformer', { cache: 'no-store' });
      assert.equal(response.status, 200);
      assert.ok(Number(response.headers.get('content-length')) > 44, 'WAV length lets the browser verify a complete response');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return Buffer.from(await response.arrayBuffer());
    };
    const imported = await getVocal(); assert.ok(imported.length > 44);
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'imported');
    const importedMarkerBefore = fs.readFileSync(importMarker, 'utf8');
    assert.equal((await request('/api/align?operation=transcribe&sep=roformer', 'POST', JSON.stringify(emptyProject))).status, 200);
    status = await finished(); assert.equal(status.vocalSource, 'imported'); assert.equal(status.result.lines[0].text, 'recognized words');
    const importedArgs = JSON.parse(fs.readFileSync(runsLog, 'utf8').trim().split('\n').at(-1));
    assert.equal(importedArgs[importedArgs.indexOf('--vocal-file') + 1], importFile);
    assert.deepEqual(await getVocal(), imported); assert.equal(fs.readFileSync(importMarker, 'utf8'), importedMarkerBefore);
    assert.equal(fs.readFileSync(extractionLog, 'utf8'), beforeTranscribe);
    // Explicit separation must use the selected generated cache, never silently substitute an RX import.
    fs.writeFileSync(direct, wav(2));
    fs.writeFileSync(direct + '.json', JSON.stringify({source: 'roformer', model: 'vocals_mel_band_roformer.ckpt'}));
    const runsBeforeExplicitSeparate = fs.readFileSync(runsLog, 'utf8');
    r = await request('/api/align?operation=separate&sep=roformer', 'POST', JSON.stringify(project));
    assert.equal(r.status, 200); status = await finished();
    assert.equal(status.vocalSource, 'roformer', 'an imported stem must not replace explicit model separation');
    const generatedResponse = await fetch(base + '/api/align/vocals?audioKey=' + key + '&sep=roformer&operation=separate', { cache: 'no-store' });
    assert.equal(generatedResponse.status, 200);
    assert.deepEqual(Buffer.from(await generatedResponse.arrayBuffer()), wav(2), 'generated download matches the selected model');
    const piece=await fetch(base+'/api/align/vocals?audioKey='+key+'&sep=roformer&operation=separate&offset=2&length=13');
    assert.equal(Number(piece.headers.get('x-vocal-size')),wav(2).length);
    assert.deepEqual(Buffer.from(await piece.arrayBuffer()),wav(2).subarray(2,15));
    assert.equal((await fetch(base+'/api/align/vocals?audioKey='+key+'&offset=-1&length=2')).status,416);
    assert.deepEqual(await getVocal(), imported, 'ordinary restore still prefers the explicitly imported stem');
    const explicitSeparateArgs = JSON.parse(fs.readFileSync(runsLog, 'utf8').trim().split('\n').at(-1));
    assert.equal(explicitSeparateArgs[explicitSeparateArgs.indexOf('--vocal-file') + 1], direct);
    assert.equal(fs.readFileSync(extractionLog, 'utf8'), beforeTranscribe, 'cached selected model does not run extraction twice');
    assert.notEqual(fs.readFileSync(runsLog, 'utf8'), runsBeforeExplicitSeparate);
    assert.equal((await request('/api/align/vocals?audioKey=' + key, 'POST', Buffer.from('not audio'))).status, 422);
    assert.deepEqual(await getVocal(), imported);
    assert.equal((await request('/api/align/vocals?audioKey=' + key, 'POST', wav(2))).status, 422);
    assert.deepEqual(await getVocal(), imported);
    assert.equal((await request('/api/align/vocals?audioKey=../../bad', 'POST', original)).status, 400);
    assert.equal((await request('/api/align/vocals?audioKey=' + '0'.repeat(64), 'POST', original)).status, 409);
    assert.equal((await request('/api/align?operation=words&audioKey=' + '0'.repeat(64), 'POST', JSON.stringify(project))).status, 409);
    // Operation and pass count separate result files, while all runs share the committed audio-only stem cache.
    const runArgs = () => fs.readFileSync(runsLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const argsValue = (args, flag) => args[args.indexOf(flag) + 1];
    const baselineRuns = runArgs().length, extractionsBeforePasses = fs.readFileSync(extractionLog, 'utf8');
    for (const query of ['operation=words&passes=0', 'operation=words&passes=4', 'operation=words&passes=2.5', 'operation=words&layers=unknown', 'operation=backing&transcribe=1']) {
      assert.equal((await request('/api/align?' + query, 'POST', JSON.stringify(project))).status, 400);
    }
    assert.equal((await request('/api/align?operation=backing', 'POST', JSON.stringify(emptyProject))).status, 400);
    assert.equal(runArgs().length, baselineRuns, 'invalid operation/options never start the worker');
    const outputPaths = new Set(), runIds = new Set();
    for (const operation of ['words', 'backing']) for (const passes of [1, 2, 3]) {
      r = await request('/api/align?operation=' + operation + '&passes=' + passes + '&layers=bgo', 'POST', JSON.stringify(project));
      assert.equal(r.status, 200); assert.ok(!runIds.has(r.data.runId)); runIds.add(r.data.runId);
      status = await finished(); assert.equal(status.operation, operation); assert.equal(status.runId, r.data.runId);
      assert.deepEqual(status.result.lines, project.lines, 'fake worker results cannot mutate the saved source lines');
      assert.deepEqual(status.result.meta, project.meta);
      const args = runArgs().at(-1), output = argsValue(args, '-o');
      assert.equal(path.dirname(output), path.join(cache, 'htdemucs', operation + '-passes' + passes));
      assert.ok(!outputPaths.has(output)); outputPaths.add(output);
      assert.equal(argsValue(args, '--stems-dir'), path.join(cache, 'htdemucs', 'out.spicy.stems'));
      assert.equal(fs.readFileSync(args[1], 'utf8'), JSON.stringify(project), 'request snapshot is isolated from result');
      assert.equal(argsValue(args, '--layers'), 'bgo');
      if (passes > 1) {
        assert.equal(argsValue(args, '--passes'), String(passes));
        assert.equal(status.pass, passes); assert.equal(status.passTotal, passes);
        assert.equal(status.track, operation === 'backing' ? 'bgo' : 'orig');
        assert.equal(status.attempted, 0); assert.equal(status.unresolved, project.lines.length);
        assert.equal(status.candidates, operation === 'backing' ? 1 : 0);
        assert.equal(status.done, 0); assert.equal(status.total, 0, 'skipped-pass counters survive stdout forwarding');
      } else {
        assert.ok(!args.includes('--passes'), 'default run retains legacy CLI behavior');
        assert.equal(status.pass, 0, 'new runs clear previous pass metadata');
      }
      if (operation === 'backing') {
        assert.ok(args.includes('--detect-back')); assert.ok(args.includes('--detect-only'));
        assert.ok(!args.includes('--vocal-file'), 'discovery must use a real backing stem even when an RX vocal exists');
        assert.ok(!args.includes('--transcribe')); assert.ok(!args.includes('--separate-only'));
        assert.equal(status.result.backingCandidates[0].bg.text, 'review echo');
        assert.deepEqual(status.plan, ['demucs','karaoke','backing']);
      } else {
        assert.equal(argsValue(args, '--vocal-file'), importFile);
        assert.ok(!args.includes('--detect-back')); assert.ok(!args.includes('--detect-only'));
        assert.deepEqual(status.result, project);
      }
    }
    assert.equal(outputPaths.size, 6);
    assert.equal(fs.readFileSync(extractionLog, 'utf8'), extractionsBeforePasses, 'changing pass count or operation never duplicates a committed vocal extraction');
    assert.deepEqual(await getVocal(), imported, 'discovery must not replace the imported vocal');
    assert.equal(fs.readFileSync(importMarker, 'utf8'), importedMarkerBefore);
    assert.deepEqual((await request('/api/project')).data, liveProject, 'review results never write the live project');
    assert.deepEqual(fs.readFileSync(path.join(tmp, 'data', 'align', 'cache', key, 'original')), original);
    await stop(); await start();
    assert.equal((await request('/api/align/audio?sep=roformer', 'POST', original)).data.vocals, true);
    assert.equal((await request('/api/align?sep=roformer')).data.vocalSource, 'imported');
  } finally {
    await stop();
    // tmp is a freshly created test-only directory, never SPICY_DIR from the caller.
    assert.ok(path.basename(tmp).startsWith('spicy-align-cache-')); fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('failed worker output is never offered as a result, and diagnostics survive the crash', { timeout: 15000 }, async () => {
  await freePort();
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'spicy-align-failure-'));
  const fake=path.join(tmp,'fake'); fs.mkdirSync(fake);
  fs.writeFileSync(path.join(fake,'align.py'), `
    const fs=require('node:fs'),args=process.argv.slice(2),out=args[args.indexOf('-o')+1];
    fs.writeFileSync(out, JSON.stringify({lines:[]}));
    console.log(JSON.stringify({done:true,out}));
    console.error('diagnostic enabled=' + process.env.PYTHONFAULTHANDLER);
    console.error('simulated native failure'); process.exit(7);
  `);
  const child=spawn(process.execPath,['server/index.ts','--http'],{cwd:process.cwd(),stdio:'ignore',env:{...process.env,SPICY_PORT:String(port),SPICY_DIR:path.join(tmp,'data'),SPICY_ALIGN_DIR:fake,SPICY_ALIGN_PY:process.execPath}});
  try {
    await ready(child);
    const saved={v:1,lines:[{t:0,end:1,text:'keep',tr:''}]};
    await request('/api/project','PUT',JSON.stringify(saved));
    await request('/api/align/audio','POST',wav());
    assert.equal((await request('/api/align?operation=separate','POST',JSON.stringify(saved))).status,200);
    let state;
    for(let i=0;i<100;i++){state=(await request('/api/align')).data;if(!state.running)break;await delay(30);}
    assert.equal(state.running,false);assert.match(state.error,/кодом 7/);assert.equal(state.result,null);
    assert.deepEqual((await request('/api/project')).data.project,saved);
    const log=fs.readFileSync(path.join(tmp,'data','align','last-run.log'),'utf8');
    assert.match(log,/diagnostic enabled=1/);assert.match(log,/simulated native failure/);
  } finally {
    if(child.exitCode===null){const closed=new Promise(resolve=>child.once('exit',resolve));child.kill();await closed;}
  }
});
