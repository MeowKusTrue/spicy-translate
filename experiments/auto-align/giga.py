"""GigaAM v4 CTC (MIT, Sber): Russian and English letters on the CPU through onnxruntime, for Aligner(kind='giga')."""
import numpy as np

REPO, REV = 'istupakov/gigaam-v4-onnx', '8dc5855a691fb7f77081a46bf74c33980647c137'
MODEL, VOCAB = 'v4_ctc.int8.onnx', 'v4_ctc_vocab.txt'
SR, FFT, HOP, MELS = 16000, 320, 160, 64
SURE = 0.6              # below: the voice may be sped up / slowed down, listen to it stretched
STRETCHES = (0.7, 1.35)
DELAY = 0.12            # s: its letters come this much after the voice (bench_aligners.py); the window is read that much later


def mel_bank():
    """HTK triangles without normalisation, like torchaudio's default"""
    top = 2595 * np.log10(1 + SR / 2 / 700)
    at = 700 * (10 ** (np.linspace(0, top, MELS + 2) / 2595) - 1)
    f = np.arange(FFT // 2 + 1) * SR / FFT
    up, down = (f - at[:-2, None]) / np.diff(at)[:-1, None], (at[2:, None] - f) / np.diff(at)[1:, None]
    return np.maximum(0, np.minimum(up, down)).astype(np.float32)


BANK = mel_bank()
HANN = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT) / FFT)).astype(np.float32)


def log_mel(x):
    x = np.asarray(x, np.float32)
    if len(x) < FFT: x = np.pad(x, (0, FFT - len(x)))
    frames = np.lib.stride_tricks.sliding_window_view(x, FFT)[::HOP] * HANN
    power = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    return np.log(np.clip(power @ BANK.T, 1e-9, 1e9)).T.astype(np.float32)


def stretch(x, k):
    """k < 1 slows the voice down (pitch moves too: that is what undoes nightcore / slowed)"""
    return np.interp(np.arange(int(len(x) / k)) * k, np.arange(len(x)), x).astype(np.float32)


class Giga:
    def __init__(self):
        import onnxruntime as ort
        from huggingface_hub import hf_hub_download
        model, vocab = (hf_hub_download(REPO, f, revision=REV) for f in (MODEL, VOCAB))
        with open(vocab, encoding='utf-8') as f: rows = [r.rsplit(' ', 1) for r in f.read().splitlines() if r]
        self.vocab = {c: int(i) for c, i in rows}
        self.blank, self.space = self.vocab['<blk>'], self.vocab['▁']
        self.session = ort.InferenceSession(model, providers=['CPUExecutionProvider'])

    def log_probs(self, x):
        mel = log_mel(x)
        lp, n = self.session.run(['raw_log_probs', 'encoded_lengths'],
                                 {'features': mel[None], 'feature_lengths': np.array([mel.shape[1]], np.int64)})
        lp = lp[0, :int(n[0])].astype(np.float64)
        lp[:, self.blank] = np.logaddexp(lp[:, self.blank], lp[:, self.space])  # a pause between words is silence for the aligner
        return lp
