"""Aligners side by side on the stems bench.py has already cut: no separation, one process.

python bench_aligners.py [w2v mms giga ...] [--speed 1.25] [--songs palma ...]
--speed: the voice is resampled first (nightcore > 1 > slowed); errors are reported in the original song's time.
vote: per word, the median start of all the listed aligners (needs three).
"""
import argparse, copy, json, os, sys, time
import numpy as np
from align import Aligner, BACK_MIN, SR, decode, fill, lang_of, pick_device, untangle
from bench import HERE, errors, stats
from giga import stretch


def scaled(project, k):
    for ln in project['lines']:
        for key in ('t', 'end'):
            if ln.get(key) is not None: ln[key] = ln[key] / k
        for sy in (ln.get('sync') or {}).values():
            for w in sy or []:
                for key in ('a', 'b'):
                    if w and w.get(key) is not None: w[key] = w[key] / k
    return project


def align_song(hand, voc, back, model, pad=1.5):
    out = copy.deepcopy(hand)
    def one(i, ln, layer, text):
        t, end = float(ln['t']), float(ln.get('end') or ln['t'] + 10)
        w, src = slice(max(0, int((t - pad) * SR)), int((end + pad) * SR)), voc
        if layer == 'bgo' and back is not None and np.sqrt(np.mean(back[w] ** 2)) >= BACK_MIN * np.sqrt(np.mean(voc[w] ** 2) + 1e-12): src = back
        return model.align(src, t - pad, end + pad, text, lang_of(text), (t, end))
    fill(out, one, True); untangle(out)
    return out


def vote(outs):
    out = copy.deepcopy(outs[0])
    for i, ln in enumerate(out['lines']):
        for layer, sy in (ln.get('sync') or {}).items():
            alts = [(o['lines'][i].get('sync') or {}).get(layer) or [] for o in outs]
            if any(len(a) != len(sy) for a in alts): continue
            for j, w in enumerate(sy):
                if w and all(a[j] and a[j].get('a') is not None for a in alts): w['a'] = float(np.median([a[j]['a'] for a in alts]))
    return out


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('kinds', nargs='*', default=['w2v', 'mms', 'giga'])
    ap.add_argument('--speed', type=float, default=1.0); ap.add_argument('--songs', nargs='*'); ap.add_argument('--fresh', action='store_true', help='ignore saved results'); a = ap.parse_args()
    dev, bench = pick_device(), os.path.join(HERE, 'bench')
    models, rows = {k: Aligner(dev, None, k) for k in a.kinds}, {}
    for song in a.songs or sorted(os.listdir(bench)):
        d, stems = os.path.join(bench, song), os.path.join(bench, song, 'htdemucs.stems')
        if not os.path.exists(os.path.join(d, 'hand.spicy.json')): continue
        with open(os.path.join(d, 'hand.spicy.json'), encoding='utf-8') as f: hand = json.load(f)
        voc, back = (stretch(decode(os.path.join(stems, n))[0], a.speed) for n in ('vocals.wav', 'backing.wav'))
        outs = {}
        for k, m in models.items():
            saved = os.path.join(d, f'aligner-{k}-{a.speed}.json')
            if a.fresh or not os.path.exists(saved):
                t = time.time(); o = scaled(align_song(scaled(copy.deepcopy(hand), a.speed), voc, back, m), 1 / a.speed)
                with open(saved, 'w', encoding='utf-8') as f: json.dump(o, f, ensure_ascii=False)
                print(f'{song} {k}: {time.time() - t:.0f} s', file=sys.stderr, flush=True)
            with open(saved, encoding='utf-8') as f: outs[k] = json.load(f)
        if len(outs) > 2: outs['vote'] = vote(list(outs.values()))
        for k, o in outs.items():
            for layer, e in errors(hand, o).items():
                if e: rows.setdefault(layer, []).append((song, k, stats(e))); rows.setdefault('all ' + layer, {}).setdefault(k, []).extend(e)
    print(f'speed x{a.speed}\n{"layer":5} {"song":10} {"model":5} {"words":>5} {"median":>7} {"p90":>7} <=100 <=200 {"bias":>7}')
    for layer in ('orig', 'bgo'):
        for song, k, s in rows.get(layer, []) + [('ALL', k, stats(e)) for k, e in rows.get('all ' + layer, {}).items()]:
            print(f'{layer:5} {song:10} {k:5} {s["n"]:5} {s["median_ms"]:5}ms {s["p90_ms"]:5}ms {s["le100"]:4}% {s["le200"]:4}% {s["bias_ms"]:5}ms')


if __name__ == '__main__': main()
