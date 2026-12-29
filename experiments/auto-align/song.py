"""w2v-bert-2.0-music-lyrics-ctc (MIT, mrfakename): letters of sung lyrics, for Aligner(kind='song').

It needs context: 30 s of the song at a time, not a single line (README: 83 % of the words within 100 ms against 80 %).
"""
import sys
import numpy as np

REPO, REV = 'mrfakename/w2v-bert-2.0-music-lyrics-ctc', '1be91455793f86de803ac0707303a0998e423ce1'
SR, FPS = 16000, 50
CORE, SIDE = 26, 2   # s: every chunk gives CORE seconds and is heard with SIDE more on both sides
DELAY = 0.044        # s: its letters come this much after the voice


class Model:
    def __init__(self, device='cpu'):
        from transformers import AutoFeatureExtractor, Wav2Vec2BertForCTC, Wav2Vec2CTCTokenizer
        self.fe = AutoFeatureExtractor.from_pretrained(REPO, revision=REV)
        tok = Wav2Vec2CTCTokenizer.from_pretrained(REPO, revision=REV)
        self.vocab, self.blank, self.gap = tok.get_vocab(), tok.pad_token_id, tok.word_delimiter_token_id
        self.m, self.device, self.audio, self.chunks = Wav2Vec2BertForCTC.from_pretrained(REPO, revision=REV).float().eval(), 'cpu', None, {}
        try: self.m, self.device = (self.m.half() if str(device).startswith('cuda') else self.m).to(device), device
        except Exception as e: self.to_cpu(e)

    def to_cpu(self, e):
        print(f'song: {type(e).__name__} ({e}); running on CPU', file=sys.stderr)
        self.m, self.device = self.m.to('cpu').float(), 'cpu'

    def run(self, x):
        import torch
        f = self.fe(x, sampling_rate=SR, return_tensors='pt')['input_features']
        with torch.no_grad(): return torch.log_softmax(self.m(f.to(self.device, self.m.dtype)).logits[0].float(), -1).cpu().numpy()

    def log_probs(self, x):
        try: lp = self.run(x)
        except Exception as e:
            if str(self.device) == 'cpu': raise
            self.to_cpu(e); lp = self.run(x)
        lp = lp.astype(np.float64)
        lp[:, self.blank] = np.logaddexp(lp[:, self.blank], lp[:, self.gap])  # a pause between words is silence for the aligner
        return lp

    def chunk(self, audio, k, shift):
        if audio is not self.audio: self.audio, self.chunks = audio, {}
        if (k, shift) not in self.chunks:
            s = k * CORE - shift; lo, a = max(0, s), max(0, s - SIDE)
            x = audio[a * SR:(s + CORE + SIDE) * SR]
            self.chunks[k, shift] = self.log_probs(x)[(lo - a) * FPS:(s + CORE - a) * FPS] if len(x) >= SR // 4 else None
        return self.chunks[k, shift]

    def heard(self, audio, t0, t1, shift=0):
        """-> (log-probs of t0..t1, its real start, s). shift moves the chunk borders: another context for another pass"""
        t0, t1 = max(0, t0) + DELAY, min(t1, len(audio) / SR) + DELAY
        first, last = int((t0 + shift) // CORE), int((t1 + shift) // CORE)
        parts = [p for p in (self.chunk(audio, k, shift) for k in range(first, last + 1)) if p is not None and len(p)]
        if not parts or t1 <= t0: return None, 0.0
        start = max(0, first * CORE - shift); i = round((t0 - start) * FPS)
        return np.concatenate(parts)[i:round((t1 - start) * FPS)], max(0.0, start + i / FPS - DELAY)
