"""Self-check without the model: python test_song.py"""
import numpy as np
import song
from align import SR, Aligner


class Fake(song.Model):
    """'да' sung at 25.5 s of a 60 s song (the first sample of each input tells which second it starts at)"""
    vocab, blank, gap = {'|': 1, 'д': 2, 'а': 3}, 0, 1
    def __init__(self): self.audio, self.chunks, self.device, self.heard_at = None, {}, 'cuda', []
    def to_cpu(self, e): self.device = 'cpu'
    def run(self, x):
        if self.device != 'cpu': raise RuntimeError('out of memory')
        at = x[0] / SR; self.heard_at.append(round(at))
        t = at + np.arange(len(x) * song.FPS // SR - 1) / song.FPS - song.DELAY
        p = np.full((len(t), 4), .01); p[:, 0] = .97; p[t > 40] = (.01, .97, .01, .01)
        for a, tok in ((25.5, 2), (26.2, 3)): k = (t >= a) & (t < a + .06); p[k] = .01; p[k, tok] = .97  # on both sides of a chunk border
        return np.log(p).astype(np.float32)


audio = np.arange(60 * SR, dtype=np.float32)
al = Aligner('cpu', None, 'song'); al.m['song'] = fake = Fake()
got = al.align(audio, 24, 28, 'д|а', 'ru', (25, 27))
assert abs(got[0][0] - 25.5) < .03 and abs(got[1][0] - 26.2) < .03 and got[0][2] > .9, got
assert fake.device == 'cpu' and fake.heard_at == [0, 24]     # the GPU failed: again on the CPU; two 30 s chunks
al.align(audio, 23, 29, 'да', 'ru'); assert len(fake.heard_at) == 2   # chunks are kept
al.shift = 9; assert abs(al.align(audio, 24, 28, 'д|а', 'ru')[1][0] - 26.2) < .03 and fake.heard_at[2:] == [15]  # another pass, another context
assert al.align(audio, 59, 63, 'да', 'ru')[-1][1] <= 60.1 and al.align(audio, 70, 74, 'да', 'ru') is None
assert al.align(audio, -1, 2, 'да', 'ru')[0][0] >= 0
assert len(al.align(audio[:SR], 0, 3, 'да', 'ru')) == 1      # shorter than a chunk
assert np.allclose(np.exp(fake.chunk(audio, 1, 0)[-100:, 0]), .98)    # a gap between words counts as silence
print('ok')
