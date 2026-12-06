import unittest
import json, os, sys, tempfile, types
from unittest.mock import patch
import numpy as np
import align
from align import consensus_spans, consensus_windows


class ConsensusTests(unittest.TestCase):
    def test_explicit_bounds_clip_only_edges_and_mark_changed_words_for_review(self):
        self.assertEqual(align.bound_spans([(.9,1.3,.9),(1.4,2.1,.8)],1,2),[(1,1.3,0),(1.4,2,0)])
        self.assertIsNone(align.bound_spans([(.5,.8,.9),(1.4,2.1,.8)],1,2))
        self.assertIsNone(align.bound_spans([(1,1.019,.9)],1,2))
        self.assertEqual(align.bound_spans([(1.1,1.4,.9)],1,2),[(1.1,1.4,.9)])

    def test_average_agreeing_passes_ignores_wrong_chorus(self):
        a = [(1, 1.4, .9), (1.5, 2, .9)]
        b = [(1.1, 1.5, .9), (1.6, 2.1, .9)]
        wrong = [(31, 31.4, .99), (31.5, 32, .99)]
        self.assertEqual(consensus_spans([a, b, wrong], 2),
                         [(1.05, 1.45, .9), (1.55, 2.05, .9)])

    def test_disagreement_missing_words_and_low_confidence_are_not_averaged(self):
        a = [(1, 2, .9), (2, 3, .9)]
        for b in [[(9, 10, .9), (10, 11, .9)], [(1, 2, .9)],
                  [(1, 2, .1), (2, 3, .1)], [(float('nan'), 2, .9), (2, 3, .9)]]:
            self.assertIsNone(consensus_spans([a, b], 2))

    def test_three_distinct_passes_mean_and_no_overlap(self):
        result = consensus_spans([[(1+x, 2+x, .8), (2+x, 3+x, .8)] for x in (0, .06, .12)], 2)
        self.assertEqual(result, [(1.06, 2.06, .8), (2.06, 3.06, .8)])

    def test_stable_phrase_keeps_low_word_score_for_review_instead_of_discarding_every_word(self):
        good = [(1,1.3,.95),(1.4,1.7,.1),(1.8,2.1,.9),(2.2,2.6,.9)]
        self.assertEqual(consensus_spans([good,good,good],4),good)
        unstable = [*good[:1],(1.71,1.79,.1),*good[2:]]
        self.assertIsNone(consensus_spans([good,unstable],4))
        for score in [float('nan'),float('inf'),-1,2]:
            bad = [*good[:1],(1.4,1.7,score),*good[2:]]
            self.assertIsNone(consensus_spans([bad,bad,bad],4))

    def test_overlapping_rows_are_not_reordered_or_accepted(self):
        maps = [{0: (1, 3), 1: (2, 4), 2: (6, 7)}]*3
        self.assertEqual(consensus_windows(maps, 3), {2: (6, 7)})

    def test_ambiguous_chain_has_no_unique_majority(self):
        self.assertIsNone(consensus_spans([[(x, x+.1, .9)] for x in (1, 1.2, 1.4)], 1))

    def test_full_run_averages_two_good_passes_and_rejects_disagreement(self):
        self.check_full_run(True)

    def test_existing_windows_keep_multiple_acoustic_passes_without_recognition(self):
        self.check_full_run(False)

    def check_full_run(self, locate):
        for offsets, expected in [([0, .1, 4], 1.05), ([0, 2, 4], None)]:
            with self.subTest(offsets=offsets), tempfile.TemporaryDirectory() as tmp:
                source, output, vocal = [os.path.join(tmp,n) for n in ('in.json','out.json','vocal.wav')]
                project = {'lines':[{'t':0,'end':9,'text':'one two','tr':'keep',
                    'sync':{'orig':[{'a':.2,'b':.8,'g':1},{'a':.7,'b':.9,'g':1}]}}]}
                with open(source,'w') as f: json.dump(project,f)
                with open(vocal,'wb') as f: f.write(b'cache')
                calls=[]
                def infer(*args):
                    shift=offsets[len(calls)]; calls.append(args)
                    return [(1+shift,1.4+shift,.9),(1.5+shift,2+shift,.9)]
                model=types.SimpleNamespace(device='cpu',align=infer)
                with patch.dict(sys.modules,{'torch':types.ModuleType('torch')}), \
                     patch.object(align,'pick_device',return_value='cpu'), patch.object(align,'hook_tqdm'), \
                     patch.object(align,'decode',return_value=np.ones((1,align.SR*10))), \
                     patch.object(align,'whisper_pipeline',return_value=object()) as pipeline, \
                     patch.object(align,'transcribe',return_value=[('one',1,1.4),('two',1.5,2)]) as recognition, \
                     patch.object(align,'Aligner',return_value=model):
                    align.main(['song.wav',source,'-o',output,'--vocal-file',vocal,'--layers','orig','--passes','3'] + (['--locate-lines'] if locate else []))
                with open(output) as f: got=json.load(f)
                self.assertEqual(recognition.call_count,3 if locate else 0)
                self.assertEqual(pipeline.call_count,1 if locate else 0)
                self.assertEqual(len(calls),3)
                self.assertEqual(got['alignmentDiagnostics']['locateLines'],locate)
                self.assertEqual(got['alignmentDiagnostics']['passes'],3)
                if expected is None:
                    self.assertEqual(got['lines'],project['lines'],'even old overlapping draft times stay unchanged')
                    self.assertTrue(got['warnings'])
                    self.assertEqual(got['alignmentDiagnostics']['failures'],[{'row':0,'layer':'orig','reason':'pass-disagreement'}])
                else:
                    self.assertEqual(got['lines'][0]['sync']['orig'][0]['a'],expected)
                    self.assertEqual(got['lines'][0]['text'],'one two')
                    self.assertEqual(got['lines'][0]['tr'],'keep')
                    self.assertEqual(got['alignmentDiagnostics']['failures'],[])


if __name__ == '__main__': unittest.main()
