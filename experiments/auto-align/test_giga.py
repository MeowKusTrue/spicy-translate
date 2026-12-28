"""Self-check without the model: python test_giga.py"""
import numpy as np
import giga
from align import SR, Aligner

t = np.arange(SR) / SR
low, high = (giga.log_mel(np.sin(2 * np.pi * f * t)) for f in (300, 3000))
assert low.shape == (64, 99) and np.isfinite(low).all()
assert low.mean(1).argmax() < high.mean(1).argmax()
assert np.isfinite(giga.log_mel(np.zeros(10))).all()  # shorter than one frame

slow = giga.stretch(np.sin(2 * np.pi * 400 * t), .5)
assert len(slow) == 2 * SR and abs(np.abs(np.fft.rfft(slow)).argmax() / 2 - 200) <= 1


class Fake:
    """'да' at 1.0-1.2 s of a 4 s window; heard clearly only when the voice is slowed down"""
    vocab, blank = {'д': 1, 'а': 2}, 0
    def __init__(self): self.calls, self.heard = 0, []
    def log_probs(self, x):
        self.calls += 1; self.heard.append(x)
        lp = np.log(np.full((len(x) // 640, 3), .02)); lp[:, 0] = np.log(.96); p = .95 if self.calls == 2 else .3
        for k, tok in ((.25, 1), (.275, 2)):
            f = int(len(lp) * k); lp[f:f + 2] = np.log((1 - p) / 2); lp[f:f + 2, tok] = np.log(p)
        return lp


al = Aligner('cpu', None, 'giga'); al.m['giga'] = fake = Fake()
ramp = np.arange(4 * SR, dtype=np.float32)
got = al.align(ramp, 0, 4, 'да', 'ru')
assert len(fake.heard[0]) == 4 * SR and fake.heard[0][0] == int(giga.DELAY * SR) and fake.heard[0][-1] == 0  # read DELAY later, same length
assert fake.calls == 2 and got[0][2] > .9, (fake.calls, got)     # unsure -> stretched once -> sure, stop
assert abs(got[0][0] - 1.0) < .1, got       # and the time is still the original song's
fake.log_probs = lambda x: (_ for _ in ()).throw(MemoryError()) if len(x) > 4 * SR else Fake().log_probs(x)
assert al.align(np.zeros(4 * SR, np.float32), 0, 4, 'да', 'ru')  # a failed retry keeps the first result
print('ok')
