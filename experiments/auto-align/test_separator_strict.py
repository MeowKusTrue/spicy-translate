import json, os, tempfile, unittest
from unittest.mock import patch
import align

class StrictSeparatorTests(unittest.TestCase):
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
