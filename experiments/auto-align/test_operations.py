"""No models/downloads: separation-only preserves projects and cached words never separate."""
import json
import io
import os
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
import numpy as np
import align


class OperationsTest(unittest.TestCase):
    def test_multipass_run_averages_every_pass_and_preserves_manual_backing_and_original(self):
        with tempfile.TemporaryDirectory() as tmp:
            source,output,vocal=[os.path.join(tmp,x) for x in ('in.json','out.json','voc.wav')]
            project={'lines':[{'t':0,'end':10,'text':'known words','tr':'keep', 'bg':{'text':'back words','tr':'keep back'},
                'sync':{'orig':[{'a':2,'b':2.8},{'a':3,'b':3.8}], 'bgo':[{'a':2.4,'b':2.6},{'a':None,'b':None}]}}]}
            with open(source,'w',encoding='utf8') as f: json.dump(project,f)
            with open(vocal,'wb') as f: f.write(b'cache')
            calls=[]
            def infer(*args):
                calls.append(args)
                confidence=.9
                return [(2.4,2.6,confidence),(2.7,3.3,confidence)]
            model=types.SimpleNamespace(device='cpu',align=infer)
            with patch.dict(sys.modules,{'torch':types.ModuleType('torch')}), \
                 patch.object(align,'pick_device',return_value='cpu'),patch.object(align,'hook_tqdm'), \
                 patch.object(align,'decode',return_value=np.ones((1,align.SR*10))), \
                 patch.object(align,'whisper_pipeline',return_value=object()), \
                 patch.object(align,'transcribe',return_value=[('back',2.4,2.6),('words',2.7,3.3)]) as recognition,patch.object(align,'Aligner',return_value=model):
                progress=io.StringIO()
                with patch.object(sys,'stdout',progress):
                    align.main(['song.wav',source,'-o',output,'--vocal-file',vocal,'--layers','bgo','--passes','3','--locate-lines','--json-progress'])
            with open(output,encoding='utf8') as f: got=json.load(f)
            self.assertEqual(len(calls),3,'every requested pass aligns the existing words')
            self.assertEqual(recognition.call_count,3)
            self.assertEqual([c.kwargs['variant'] for c in recognition.call_args_list],[0,1,2])
            self.assertEqual(len(set((c[1],c[2]) for c in calls)),3,'different acoustic contexts')
            self.assertEqual(got['lines'][0]['sync']['bgo'][0],project['lines'][0]['sync']['bgo'][0])
            self.assertEqual(got['lines'][0]['sync']['orig'],project['lines'][0]['sync']['orig'])
            self.assertEqual(got['lines'][0]['sync']['bgo'][1],{'a':2.7,'b':3.3,'c':.9,'g':1})
            self.assertNotIn('alignmentCandidates',got)
            events=[json.loads(line) for line in progress.getvalue().splitlines()]
            self.assertEqual(next(e['plan'] for e in events if 'plan'in e),['locate','align'])
            self.assertEqual({e['pass'] for e in events if e.get('stage')=='locate'},{1,2,3})
            with open(source,encoding='utf8') as f: self.assertEqual(json.load(f),project)

    def test_detect_only_preserves_project_and_never_initializes_word_aligner(self):
        with tempfile.TemporaryDirectory() as tmp:
            source,output = [os.path.join(tmp,x) for x in ('in.json','out.json')]
            project = {'meta':{'title':'keep'},'lines':[{'t':1,'end':3,'text':'known words','tr':'translation',
                'sync':{'orig':[{'a':1,'b':2},{'a':2,'b':3}]},'approved':{'orig':True}}]}
            with open(source,'w',encoding='utf8') as f: json.dump(project,f)
            with patch.dict(sys.modules,{'torch':types.ModuleType('torch')}), \
                 patch.object(align,'pick_device',return_value='cpu'),patch.object(align,'hook_tqdm'), \
                 patch.object(align,'separate',return_value=(np.ones(align.SR*5),np.ones(align.SR*5),'vocals.wav')) as separate, \
                 patch.object(align,'transcribe',return_value=[('new',1.2,1.5),('echo',1.5,1.9)]), \
                 patch.object(align,'Aligner',side_effect=AssertionError('word aligner forbidden')):
                progress=io.StringIO()
                with patch.object(sys,'stdout',progress):
                    align.main(['song.wav',source,'-o',output,'--detect-back','--detect-only','--json-progress'])
            with open(output,encoding='utf8') as f: result=json.load(f)
            self.assertEqual({k:v for k,v in result.items() if k not in ('backingCandidates','warnings')},project)
            self.assertFalse(result.get('warnings'))
            self.assertEqual(result['backingCandidates'][0]['bg']['text'],'new echo')
            self.assertEqual(result['backingCandidates'][0]['text'],'')
            self.assertTrue(separate.call_args.args[3],'explicit backing detection requires the backing stem')
            events=[json.loads(line) for line in progress.getvalue().splitlines()]
            self.assertEqual(next(e['plan'] for e in events if 'plan'in e),['demucs','karaoke','backing'])
            self.assertTrue(events[-1]['done'])

    def test_discovery_retries_only_unresolved_regions_with_changed_crops_and_one_model(self):
        lines=[{'t':1,'end':2,'text':'known one'},{'t':5,'end':6,'text':'known two'}]
        sizes,events=[],[]
        def transcribe(audio,*args,**kw):
            sizes.append(len(audio))
            if len(sizes)==2: return [('echo',.6,1)]
            if len(sizes)==4: return [('echo',.2,.5)]
            return []
        with patch.object(align,'whisper_pipeline',return_value=object()) as model, \
             patch.object(align,'transcribe',side_effect=transcribe), \
             patch.dict(align.PROG,{'emit':lambda **e:events.append(e)}):
            got=align.detect_backing_passes(np.ones(align.SR*8),lines,'cpu',None,'turbo',3)
        self.assertEqual(sizes,[align.SR*8,align.SR*2,align.SR*2,align.SR])
        self.assertEqual([c['t'] for c in got],[1.1,5.2])
        self.assertEqual(events[-1]['attempted'],4)
        self.assertEqual(events[-1]['resolved'],2)
        self.assertEqual(events[-1]['unresolved'],0)
        self.assertEqual(events[-1]['candidates'],2)
        model.assert_called_once()

    def test_existing_backing_retry_returns_its_own_candidate_and_leaves_manual_layers_intact(self):
        source=[{'t':2,'end':5,'text':'original','bg':{'text':'one two','tr':'перевод'},
            'sync':{'orig':[{'a':2,'b':5}], 'bgo':[{'a':3,'b':3.5},{'a':None,'b':None}]}}]
        project={'lines':json.loads(json.dumps(source))}
        snapshot=json.loads(json.dumps(project))
        calls,events=[],[]
        def refine(layer,lo,hi,text):
            calls.append((layer,lo,hi,text));return [(2.5,3,.9),(3.6,4,.9)]
        with patch.dict(align.PROG,{'emit':lambda **e:events.append(e)}):
            got=align.timing_recovery(project,source,{0:(2,5)},10,refine,3,('orig','bgo'))
        self.assertEqual(project,snapshot)
        self.assertEqual(calls,[('bgo',1.65,5.35,'one two')])
        self.assertEqual(got[0]['layer'],'bgo')
        self.assertEqual(got[0]['line']['sync']['bgo'][0]['a'],3)
        self.assertNotIn('orig',got[0]['line']['sync'])
        self.assertEqual(events[-1]['track'],'bgo')
        self.assertEqual(events[-1]['resolved'],1)

    def test_unanchored_recovery_does_not_run_model_or_claim_resolved_rows(self):
        source=[{'t':0,'end':3,'text':'known words'}]
        project={'lines':json.loads(json.dumps(source))}
        events=[]
        with patch.dict(align.PROG,{'emit':lambda **e:events.append(e)}):
            candidates=align.timing_recovery(project,source,{},90,
                lambda *args:self.fail('no trusted anchor means no inference'),3,('orig',))
        self.assertEqual(candidates,[])
        self.assertEqual(project['lines'],source)
        self.assertTrue(project['warnings'])
        self.assertEqual(events[-1]['attempted'],0)
        self.assertEqual(events[-1]['unresolved'],1)
        self.assertEqual(events[-1]['resolved'],0)

    def test_discovery_retry_failure_retains_prior_candidates_and_reports_the_failed_window(self):
        lines=[{'t':1,'end':2,'text':'known one'},{'t':5,'end':6,'text':'known two'}]
        from unittest.mock import Mock
        transcribe=Mock(side_effect=[[('echo',1.2,1.5)],RuntimeError('fake window failure')])
        warnings=[]
        with patch.object(align,'whisper_pipeline',return_value=object()),patch.object(align,'transcribe',transcribe):
            got=align.detect_backing_passes(np.ones(align.SR*8),lines,'cpu',None,'turbo',2,warnings)
        self.assertEqual(len(got),1)
        self.assertEqual(got[0]['t'],1.2)
        self.assertEqual(len(warnings),1)
        self.assertIn('fake window failure',warnings[0])

    def test_bgo_only_run_cannot_retime_original_even_during_postprocessing(self):
        with tempfile.TemporaryDirectory() as tmp:
            source,output,vocal=[os.path.join(tmp,x) for x in ('in.json','out.json','voc.wav')]
            project={'lines':[{'t':0,'end':2,'text':'one two','bg':{'text':'echo','tr':''},
                'sync':{'orig':[{'a':0,'b':1,'g':1},{'a':.5,'b':2,'g':1}]}}]}
            with open(source,'w',encoding='utf8') as f: json.dump(project,f)
            with open(vocal,'wb') as f: f.write(b'cache')
            model=types.SimpleNamespace(device='cpu',align=lambda *args:[(.4,.9,.8)])
            with patch.dict(sys.modules,{'torch':types.ModuleType('torch')}), \
                 patch.object(align,'pick_device',return_value='cpu'),patch.object(align,'hook_tqdm'), \
                 patch.object(align,'decode',return_value=np.ones((1,align.SR*3))),patch.object(align,'Aligner',return_value=model):
                align.main(['song.wav',source,'-o',output,'--vocal-file',vocal,'--layers','bgo'])
            with open(output,encoding='utf8') as f: got=json.load(f)
            self.assertEqual(got['lines'][0]['sync']['orig'],project['lines'][0]['sync']['orig'])
            self.assertEqual(got['lines'][0]['sync']['bgo'],[{'a':.4,'b':.9,'g':1,'c':.8}])

    def test_recovery_returns_separate_proposals_without_applying_or_losing_manual_layers(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, output, vocal = [os.path.join(tmp, x) for x in ('in.json', 'out.json', 'vocal.wav')]
            project = {'lines': [
                {'text':'left', 't':1, 'end':2, 'sync':{'orig':[{'a':1,'b':2}]}},
                {'text':'target', 't':0, 'end':1, 'tr':'translation', 'sync':{'tr':[{'a':0,'b':1}]}},
                {'text':'right', 't':6, 'end':7, 'sync':{'orig':[{'a':6,'b':7}]}}]}
            with open(source,'w',encoding='utf8') as f: json.dump(project,f)
            with open(vocal,'wb') as f: f.write(b'cached')
            model = types.SimpleNamespace(device='cpu', align=lambda *args: [(1,2,.9),(3,4,.8),(6,7,.9)])
            with patch.dict(sys.modules, {'torch': types.ModuleType('torch')}), \
                 patch.object(align,'pick_device',return_value='cpu'), patch.object(align,'hook_tqdm'), \
                 patch.object(align,'decode',return_value=np.zeros((1,160000))), \
                 patch.object(align,'transcribe',return_value=[]), patch.object(align,'Aligner',return_value=model):
                align.main(['original.wav',source,'-o',output,'--vocal-file',vocal,'--locate-lines','--snap','0'])
            with open(output,encoding='utf8') as f: result=json.load(f)
            self.assertEqual(result['lines'],project['lines'])
            self.assertEqual(result['alignmentCandidates'][0]['row'],1)
            self.assertEqual(result['alignmentCandidates'][0]['line']['sync']['orig'],[{'a':3,'b':4,'g':1,'c':.8}])
            self.assertFalse(result.get('warnings'))

    def test_locate_selected_repeat_uses_manual_context_and_preserves_other_rows(self):
        from unittest.mock import Mock
        for ambiguous in (False, True):
            with self.subTest(ambiguous=ambiguous), tempfile.TemporaryDirectory() as tmp:
                source, output, vocal = [os.path.join(tmp, x) for x in ('in.json', 'out.json', 'RX.wav')]
                # This is the full-song request produced when only the last row is selected.
                first = {'t': 10, 'end': 12, 'text': 'это припев', 'approved': {'orig': True, 'bgo': True},
                         'sync': {'orig': [{'a': 10, 'b': 11}, {'a': 11, 'b': 12}]}}
                target = {'t': 0, 'end': 2, 'text': 'это припев', 'sync': {'orig': [{'a': 0, 'b': 1, 'g': 1}, {'a': 1, 'b': 2, 'g': 1}]}}
                if ambiguous:  # A nonselected draft is protected but is not a trusted time anchor.
                    for word in first['sync']['orig']: word['g'] = 1
                project = {'lines': [first, target]}
                with open(source, 'w', encoding='utf8') as f: json.dump(project, f)
                with open(vocal, 'wb') as f: f.write(b'cached input')
                refine = Mock(return_value=[(60.1, 60.9), (61, 61.7)])
                model = types.SimpleNamespace(device='cpu', align=refine)
                with patch.dict(sys.modules, {'torch': types.ModuleType('torch')}), \
                     patch.object(align, 'pick_device', return_value='cpu'), patch.object(align, 'hook_tqdm'), \
                     patch.object(align, 'separate', side_effect=AssertionError('separator forbidden')), \
                     patch.object(align, 'decode', return_value=np.zeros((1, 16000))), \
                     patch.object(align, 'transcribe', return_value=[('это', 60, 60.8), ('припев', 61, 61.8)]), \
                     patch.object(align, 'Aligner', return_value=model):
                    align.main(['original.wav', source, '-o', output, '--vocal-file', vocal, '--locate-lines', '--snap', '0'])
                with open(output, encoding='utf8') as f: result = json.load(f)
                self.assertEqual(result['lines'][0], first)
                if ambiguous:
                    refine.assert_not_called()
                    self.assertEqual(result['lines'][1], target)
                    self.assertIn('для строк: 2.', result['warnings'][0])
                else:
                    refine.assert_called_once()
                    self.assertEqual(refine.call_args.args[-1], (60, 61.8))
                    self.assertEqual(result['lines'][1]['sync']['orig'][0]['a'], 60.1)
                    self.assertFalse(result.get('warnings'))
                with open(source, encoding='utf8') as f: self.assertEqual(json.load(f), project)

    def test_separate_only_never_recognizes_or_aligns(self):
        for project in ({'lines': [], 'meta': {'title': 'empty'}},
                        {'lines': [{'t': 1, 'end': 3, 'text': 'hello', 'tr': 'hi', 'sync': {'orig': [{'a': 1, 'b': 2}]}}], 'warnings': ['keep']}):
            with self.subTest(project=project), tempfile.TemporaryDirectory() as tmp:
                source, output = os.path.join(tmp, 'in.json'), os.path.join(tmp, 'out.json')
                with open(source, 'w', encoding='utf8') as f: json.dump(project, f)
                with patch.dict(sys.modules, {'torch': types.ModuleType('torch')}), \
                     patch.object(align, 'pick_device', return_value='cpu'), patch.object(align, 'hook_tqdm'), \
                     patch.object(align, 'separate', return_value=(np.zeros(10), None, 'vocals.wav')) as separate, \
                     patch.object(align, 'transcribe', side_effect=AssertionError('ASR forbidden')), \
                     patch.object(align, 'Aligner', side_effect=AssertionError('CTC forbidden')):
                    progress = io.StringIO()
                    with patch.object(sys, 'stdout', progress):
                        align.main(['original.wav', source, '-o', output, '--json-progress', '--separate-only', '--transcribe', '--detect-back', '--locate-lines'])
                    events = [json.loads(line) for line in progress.getvalue().splitlines()]
                    self.assertEqual(next(e['plan'] for e in events if 'plan' in e), ['demucs'])
                    self.assertTrue(events[-1]['done'])
                    self.assertEqual(events[-1]['out'], os.path.abspath(output))
                    self.assertFalse(separate.call_args.args[3], 'karaoke must be disabled')
                with open(output, encoding='utf8') as f: self.assertEqual(json.load(f), project)

    def test_cached_separate_only_and_words_skip_separator(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, output, vocal = [os.path.join(tmp, x) for x in ('in.json', 'out.json', 'RX.wav')]
            with open(source, 'w') as f: json.dump({'lines': [{'t': 0, 'end': 1, 'text': 'hello'}]}, f)
            with open(vocal, 'wb') as f: f.write(b'checked by server')
            with patch.dict(sys.modules, {'torch': types.ModuleType('torch')}), \
                 patch.object(align, 'pick_device', return_value='cpu'), patch.object(align, 'hook_tqdm'), \
                 patch.object(align, 'separate', side_effect=AssertionError('separator forbidden')), \
                 patch.object(align, 'decode', return_value=np.zeros((1, 16000))) as decode, \
                 patch.object(align, 'Aligner', return_value=types.SimpleNamespace(device='cpu')), \
                 patch.object(align, 'fill', return_value={}):
                align.main(['original.wav', source, '-o', output, '--vocal-file', vocal, '--separate-only'])
                decode.assert_not_called()
                align.main(['original.wav', source, '-o', output, '--vocal-file', vocal, '--no-karaoke'])
                decode.assert_called_once_with(vocal)

    def test_cached_transcribe_recognizes_full_vocal_without_separation(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, output, vocal = [os.path.join(tmp, x) for x in ('in.json', 'out.json', 'RX.wav')]
            project = {'lines': [], 'meta': {'title': 'no lyrics', 'artist': 'preserve'}, 'warnings': ['keep'], 'backingCandidates': []}
            with open(source, 'w', encoding='utf8') as f: json.dump(project, f)
            with open(vocal, 'wb') as f: f.write(b'cached input')
            audio = np.zeros(16000)
            model = types.SimpleNamespace(device='cpu', align=lambda *args: [(0.1, 0.4), (0.5, 0.9)])
            with patch.dict(sys.modules, {'torch': types.ModuleType('torch')}), \
                 patch.object(align, 'pick_device', return_value='cpu'), patch.object(align, 'hook_tqdm'), \
                 patch.object(align, 'separate', side_effect=AssertionError('separation/karaoke forbidden')), \
                 patch.object(align, 'decode', return_value=audio[None, :]) as decode, \
                 patch.object(align, 'transcribe', return_value=[('recognized', .1, .4), ('words', .5, .9)]) as asr, \
                 patch.object(align, 'Aligner', return_value=model):
                progress = io.StringIO()
                with patch.object(sys, 'stdout', progress):
                    align.main(['original.wav', source, '-o', output, '--vocal-file', vocal, '--transcribe', '--json-progress'])
                decode.assert_called_once_with(vocal)
                asr.assert_called_once()
                self.assertTrue(np.shares_memory(asr.call_args.args[0], audio))
                self.assertEqual(asr.call_args.args[1:], ('cpu', None, 'turbo'))
                events = [json.loads(line) for line in progress.getvalue().splitlines()]
                self.assertEqual(next(e['plan'] for e in events if 'plan' in e), ['transcribe', 'align'])
                self.assertEqual(events[-1]['vocals'], os.path.abspath(vocal))
            with open(output, encoding='utf8') as f: result = json.load(f)
            self.assertEqual({**result, 'lines': []}, project)
            self.assertEqual(result['lines'][0]['text'], 'recognized words')
            self.assertTrue(all(w['g'] == 1 for w in result['lines'][0]['sync']['orig']))
            self.assertNotIn('bg', result['lines'][0])
            with open(source, encoding='utf8') as f: self.assertEqual(json.load(f), project)
            with open(vocal, 'rb') as f: self.assertEqual(f.read(), b'cached input')
            self.assertFalse(os.path.exists(os.path.splitext(output)[0] + '.stems'))

    def test_separator_requires_committed_identity_and_reuses_actual_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            direct, fallback = os.path.join(tmp, 'vocals-roformer.wav'), os.path.join(tmp, 'vocals.wav')
            def generate(song, output, work):
                with open(output, 'wb') as f: f.write(b'new stem')
            with open(direct, 'wb') as f: f.write(b'uncommitted old stem')
            with patch.object(align, 'roformer_vocals', side_effect=generate) as generate_mock, \
                 patch.object(align, 'decode', return_value=np.zeros((1, 16))):
                self.assertEqual(align.separate('original', tmp, 'cpu', False, sep='roformer')[2], direct)
                generate_mock.assert_called_once()
                with open(direct + '.json', encoding='utf8') as f:
                    self.assertEqual(json.load(f), {'source': 'roformer', 'model': align.ROFORMER})
                self.assertFalse(os.path.exists(direct + '.json.tmp'))
                align.separate('original', tmp, 'cpu', False, sep='roformer')
                generate_mock.assert_called_once()  # committed same identity is reusable
                with open(direct + '.json', 'w') as f: json.dump({'source': 'roformer', 'model': 'wrong'}, f)
                align.separate('original', tmp, 'cpu', False, sep='roformer')
                self.assertEqual(generate_mock.call_count, 2)
                with open(direct + '.json', 'w') as f: json.dump({'source': 'htdemucs', 'model': 'htdemucs'}, f)
                with open(fallback, 'wb') as f: f.write(b'completed fallback')
                with open(fallback + '.json', 'w') as f: json.dump({'source': 'htdemucs', 'model': 'htdemucs'}, f)
                self.assertEqual(align.separate('original', tmp, 'cpu', False, sep='roformer')[2], fallback)
                self.assertEqual(generate_mock.call_count, 2, 'completed fallback must not extract again')
                with open(fallback + '.json', encoding='utf8') as f:
                    self.assertEqual(json.load(f), {'source': 'htdemucs', 'model': 'htdemucs'})

    def test_kim_vocal_2_uses_its_mdx_model_and_committed_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            direct = os.path.join(tmp, 'vocals-kim-vocal-2.wav')
            def generate(song, output, work):
                with open(output, 'wb') as f: f.write(b'kim stem')
            with patch.object(align, 'kim_vocal_2', side_effect=generate) as generate_mock, \
                 patch.object(align, 'decode', return_value=np.zeros((1, 16))):
                self.assertEqual(align.separate('original', tmp, 'cpu', False, sep='kim-vocal-2')[2], direct)
                generate_mock.assert_called_once()
                with open(direct + '.json', encoding='utf8') as f:
                    self.assertEqual(json.load(f), {'source': 'kim-vocal-2', 'model': 'Kim_Vocal_2.onnx'})
                align.separate('original', tmp, 'cpu', False, sep='kim-vocal-2')
                generate_mock.assert_called_once()
                with open(direct + '.json', 'w') as f: json.dump({'source': 'kim-vocal-2', 'model': 'wrong'}, f)
                align.separate('original', tmp, 'cpu', False, sep='kim-vocal-2')
                self.assertEqual(generate_mock.call_count, 2)


if __name__ == '__main__': unittest.main()
