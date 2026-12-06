import json, os, tempfile, unittest, sys, types
from unittest.mock import patch
import align

class StrictSeparatorTests(unittest.TestCase):
    def test_both_vocal_models_receive_native_cache_path(self):
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ,{'SPICY_DIR':work}):
            calls=[]
            class Separator:
                def __init__(self,**kwargs):
                    calls.append(kwargs)
                    self.work=kwargs['output_dir']
                    self.assert_path=kwargs['model_file_dir']
                def load_model(self,**kwargs): pass
                def separate(self,song):
                    name='song_(vocals)_test.wav'
                    with open(os.path.join(self.work,name),'wb') as f:f.write(b'test')
                    return [name]
            modules={'audio_separator':types.ModuleType('audio_separator'),
                     'audio_separator.separator':types.SimpleNamespace(Separator=Separator)}
            with patch.dict(sys.modules,modules):
                for fn in (align.roformer_vocals,align.kim_vocal_2):
                    output=os.path.join(work,'voc.wav');fn('song.wav',output,work)
                    self.assertTrue(os.path.isfile(output))
                    os.remove(output)
            self.assertEqual(len(calls),2)
            for args in calls:self.assertEqual(args['model_file_dir'],os.path.join(work,'models','audio-separator'))
    def test_explicit_native_model_cache_is_created_inside_app_data(self):
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ,{'SPICY_DIR':work}):
            directory=align.separator_model_dir('unused')
            self.assertTrue(os.path.isabs(directory))
            self.assertTrue(os.path.isdir(directory))
            self.assertEqual(directory,os.path.join(work,'models','audio-separator'))
    def test_explicit_roformer_retries_model_despite_old_demucs_cache_and_never_silently_substitutes(self):
        with tempfile.TemporaryDirectory() as work:
            fallback=os.path.join(work,'vocals.wav')
            with open(fallback,'wb') as f:f.write(b'old')
            with open(fallback+'.json','w') as f:json.dump({'source':'htdemucs','model':'htdemucs'},f)
            with patch.object(align,'roformer_vocals',side_effect=RuntimeError('test model failure')) as model:
                with self.assertRaisesRegex(RuntimeError,'HTDemucs не подставлялся'):
                    align.separate('song.wav',work,'cpu',False,sep='roformer',strict=True)
                model.assert_called_once()
            with open(fallback,'rb') as f:self.assertEqual(f.read(),b'old')
