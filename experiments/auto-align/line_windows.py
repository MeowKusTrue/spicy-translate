"""Conservative, ordered ASR anchors for known lyrics, including repeated choruses."""
from collections import Counter
from difflib import SequenceMatcher
import math
import re
from numbers import Real


def _tokens(text):
    return re.findall(r"[^\W_]+", text.replace('|', '').casefold().replace('ё', 'е'))


def _valid(a, b):
    return (isinstance(a, Real) and not isinstance(a, bool) and isinstance(b, Real) and not isinstance(b, bool)
            and math.isfinite(a) and math.isfinite(b) and 0 <= a < b)


def _ordered_windows(lines, words):
    """Keep only matches shared by every best ordered assignment, never pick a repeat by chance."""
    source = [_tokens(line.get('text') or '') for line in lines]
    heard, times = [], []
    for word in words:
        for token in _tokens(word.get('word') or ''):
            heard.append(token)
            times.append((word['a'], word['b']))
    if not heard:
        return {}
    source_counts = Counter(token for row in source for token in row)
    heard_counts = Counter(heard)
    positions = {}
    for j, token in enumerate(heard):
        positions.setdefault(token, []).append(j)
    # Time coordinates also prohibit assigning overlapping ASR words to separate lines.
    points = sorted({t for pair in times for t in pair})
    index = {t: i for i, t in enumerate(points)}
    # Coverage wins over all possible unmatched ASR tokens in an assignment.
    # Only equal total coverage is broken by fewer insertions, never by time.
    coverage_weight = len(heard) * len(lines) + 1
    candidates = []
    for tokens in source:
        row, n = [], len(tokens)
        if n and not (n == 1 and (source_counts[tokens[0]] > 1 or heard_counts[tokens[0]] > 1)):
            for start in positions.get(tokens[0], []):
                # Tolerate a few missing/inserted ASR words; require both edges and 80% coverage.
                for end in range(start, min(len(heard), start + n + max(2, n // 4))):
                    if heard[end] != tokens[-1]:
                        continue
                    a, b = times[start][0], times[end][1]
                    if b - a < .04 * n or b - a > max(20, n * 1.5):
                        continue
                    covered = sum(block.size for block in SequenceMatcher(None, tokens, heard[start:end+1], autojunk=False).get_matching_blocks())
                    if covered >= math.ceil(n * .8):
                        unmatched = end - start + 1 - covered
                        row.append((index[a], index[b], covered * coverage_weight - unmatched))
        candidates.append(list(set(row)))
    m = len(points)
    forward = [[0] * m]
    for row in candidates:
        prev, cur = forward[-1], forward[-1].copy()
        for a, b, score in row:
            cur[b] = max(cur[b], prev[a] + score)
        for j in range(1, m):
            cur[j] = max(cur[j], cur[j-1])
        forward.append(cur)
    backward = [[0] * m for _ in range(len(lines) + 1)]
    for i in range(len(lines)-1, -1, -1):
        nxt, cur = backward[i+1], backward[i+1].copy()
        for a, b, score in candidates[i]:
            cur[a] = max(cur[a], score + nxt[b])
        for j in range(m-2, -1, -1):
            cur[j] = max(cur[j], cur[j+1])
        backward[i] = cur
    best, result = forward[-1][-1], {}
    for i, row in enumerate(candidates):
        # If omitting the line is equally good, even a single candidate is not reliable.
        if any(a + b == best for a, b in zip(forward[i], backward[i+1])):
            continue
        choices = {(a, b) for a, b, score in row if forward[i][a] + score + backward[i+1][b] == best}
        if len(choices) == 1:
            a, b = choices.pop()
            result[i] = (points[a], points[b])
    return result


def locate_line_windows(lines, words, anchors=None):
    """Locate each occurrence in song order, bounded by trusted manual word timings.

    Rough line t/end values are not anchors. If ASR missed a repeat and its
    occurrence is ambiguous, leave it unchanged. Inputs are never modified.
    """
    words = sorted((word for word in words if _valid(word.get('a'), word.get('b'))), key=lambda w: w['a'])
    anchors = {i: pair for i, pair in (anchors or {}).items()
               if isinstance(i, int) and 0 <= i < len(lines) and _valid(*pair)}
    result = dict(anchors)
    bounds = [(-1, (0, 0)), *sorted(anchors.items()), (len(lines), (math.inf, math.inf))]
    for (left, (_, lower)), (right, (upper, _)) in zip(bounds, bounds[1:]):
        if right <= left + 1 or lower >= upper:
            continue
        segment = [word for word in words if word['a'] >= lower and word['b'] <= upper]
        for i, window in _ordered_windows(lines[left+1:right], segment).items():
            result[left+1+i] = window
    return dict(sorted(result.items()))


def recovery_groups(lines, located, duration, max_window=30):
    """Bound missing lyrics by neighboring occurrences, never guessed LRC coordinates.

    Long unanchored regions need another anchor; forcing them into short guessed
    windows could assign a repeated chorus to the wrong occurrence.
    """
    if any(not 0 <= i < len(lines) or not _valid(*pair) or pair[1] > duration for i, pair in located.items()):
        return
    anchors = sorted(located.items())
    if not anchors:
        return
    bounds = [(-1, (0, 0)), *anchors, (len(lines), (duration, duration))]
    for (left, start), (right, end) in zip(bounds, bounds[1:]):
        missing = [i for i in range(left + 1, right) if _tokens(lines[i].get('text') or '')]
        if not missing or start[1] > end[0]:
            continue
        context = ([left] if left >= 0 else []) + missing + ([right] if right < len(lines) else [])
        lo, hi = max(0, start[0] - .4), min(duration, end[1] + .4)
        if .25 <= hi - lo <= max_window:
            yield missing, context, lo, hi


def recover_line_candidates(lines, located, duration, refine, unitize, eligible, passes=1, progress=None, retry_rows=()):
    """Return review-only acoustic candidates. Never promotes them to trusted anchors."""
    if type(passes) is not int or passes not in (1, 2, 3):
        raise ValueError('passes must be 1, 2 or 3')
    if passes > 1:
        return _recover_passes(lines, located, duration, refine, unitize, eligible, passes, progress, retry_rows)
    candidates = []
    for missing, context, lo, hi in recovery_groups(lines, located, duration):
        targets = [i for i in missing if eligible(i)]
        if not targets:
            continue
        counts = [len(unitize(lines[i]['text'])) for i in context]
        got = refine(lo, hi, ' '.join(lines[i]['text'] for i in context))
        if not got or len(got) != sum(counts):
            continue
        if any(len(w) < 3 or not _valid(w[0], w[1]) or w[0] < lo or w[1] > hi
               or w[2] is not None and (not math.isfinite(w[2]) or not 0 <= w[2] <= 1) for w in got):
            continue
        if any(got[k][0] < got[k-1][1] - .002 for k in range(1, len(got))):
            continue
        offset, spans = 0, {}
        for i, count in zip(context, counts):
            spans[i] = got[offset:offset+count]
            offset += count
        # A badly misplaced context phrase makes every proposal in this window suspect.
        if any(i in located and (abs(spans[i][0][0] - located[i][0]) > .75
                                 or abs(spans[i][-1][1] - located[i][1]) > .75) for i in context):
            continue
        for i in targets:
            if not spans[i]:
                continue
            candidates.append({'row': i, 'spans': spans[i]})
    return candidates


def confident_spans(spans):
    """Conservative retry stop rule, not a calibrated probability of correct lyrics."""
    scores = [w[2] if len(w) > 2 and w[2] is not None else 0 for w in spans]
    return bool(scores and min(scores) >= .5 and sum(scores) / len(scores) >= .65)


def _recover_passes(lines, located, duration, refine, unitize, eligible, passes, progress, retry_rows):
    targets = {i for i in range(len(lines)) if eligible(i) and (i not in located or i in retry_rows)}
    found, seen, attempted = {}, set(), 0
    groups = list(recovery_groups(lines, located, duration))
    valid_anchors = all(_valid(*pair) and pair[1] <= duration for pair in located.values())
    valid_anchors = valid_anchors and all(located[a][1] <= located[b][0] for a,b in zip(sorted(located), sorted(located)[1:]))
    def resolved(i): return i in found and confident_spans(found[i])
    def notify(number, done, total):
        if progress:
            progress(**{'pass':number, 'passTotal':passes, 'done':done, 'total':total,
                        'attempted':attempted, 'resolved':sum(resolved(i) for i in targets),
                        'unresolved':sum(not resolved(i) for i in targets), 'candidates':len(found)})
    for number in range(1, passes + 1):
        jobs = []
        if valid_anchors:
            for missing, context, lo, hi in groups:
                wanted = [i for i in missing if i in targets and not resolved(i)]
                if not wanted: continue
                left = max((i for i in located if i < missing[0]), default=None)
                right = min((i for i in located if i > missing[-1]), default=None)
                lower = located[left][1] if left is not None else 0
                upper = located[right][0] if right is not None else duration
                if number == 2:
                    lo, hi = (located[left][0] if left is not None else 0), (located[right][1] if right is not None else duration)
                elif number == 3:
                    context, lo, hi = missing, lower, upper
                jobs.append((wanted, context, lo, hi, lower, upper))
            if number > 1:
                for i in sorted(targets.intersection(located)):
                    if resolved(i): continue
                    a,b = located[i]
                    # Re-crop a weak located row without moving its trusted occurrence.
                    pad = .35 if number == 2 else 0
                    left = max((j for j in located if j < i), default=None)
                    right = min((j for j in located if j > i), default=None)
                    lo = max(0, a-pad, located[left][1] if left is not None else 0)
                    hi = min(duration, b+pad, located[right][0] if right is not None else duration)
                    if .25 <= hi-lo <= 30: jobs.append(([i],[i],lo,hi,a,b))
        unique = []
        for wanted, context, lo, hi, lower, upper in jobs:
            text = ' '.join(lines[i]['text'] for i in context)
            key = (lo,hi,text)
            if key in seen or not .25 <= hi-lo <= 30: continue
            seen.add(key); unique.append((wanted,context,lo,hi,lower,upper,text))
        notify(number,0,len(unique))
        for done,(wanted,context,lo,hi,lower,upper,text) in enumerate(unique,1):
            attempted += 1
            counts = [len(unitize(lines[i]['text'])) for i in context]
            got = refine(lo,hi,text)
            if got and len(got) == sum(counts) and all(len(w)>=3 and _valid(w[0],w[1]) and lo<=w[0]<w[1]<=hi
                and (w[2] is None or isinstance(w[2],Real) and not isinstance(w[2],bool) and math.isfinite(w[2]) and 0<=w[2]<=1) for w in got) \
                and all(got[k][0]>=got[k-1][1]-.002 for k in range(1,len(got))):
                offset, spans = 0, {}
                for i,count in zip(context,counts): spans[i]=got[offset:offset+count]; offset+=count
                context_ok = all(i in wanted or i not in located or spans[i] and abs(spans[i][0][0]-located[i][0])<=.75
                                 and abs(spans[i][-1][1]-located[i][1])<=.75 for i in context)
                if context_ok:
                    for i in wanted:
                        proposal = list(spans[i])
                        manual = (lines[i].get('sync') or {}).get('orig') or []
                        if len(manual)==len(proposal):
                            for k,w in enumerate(manual):
                                if w and not w.get('g') and _valid(w.get('a'),w.get('b')):
                                    proposal[k]=(w['a'],w['b'],proposal[k][2])
                        if not proposal or proposal[0][0]<lower-.002 or proposal[-1][1]>upper+.002: continue
                        if any(proposal[k][0]<proposal[k-1][1]-.002 for k in range(1,len(proposal))): continue
                        if any((j<i and other[-1][1]>proposal[0][0]+.002) or (j>i and proposal[-1][1]>other[0][0]+.002)
                               for j,other in found.items() if j!=i): continue
                        score = lambda ws: sum(w[2] or 0 for w in ws)/len(ws)
                        if i not in found or score(proposal)>score(found[i]): found[i]=proposal
            notify(number,done,len(unique))
    return [{'row':i,'spans':found[i]} for i in sorted(found)]
