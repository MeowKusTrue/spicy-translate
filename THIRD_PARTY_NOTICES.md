# Additional text-processing components

- Hypher 0.2.5 — Bram Stein, BSD-3-Clause. Source and license: https://github.com/bramstein/hypher (BSD.txt).
- Russian hyphenation patterns, hyphenation.ru 0.2.1 — respective pattern creators and maintainers; Russian table contact: crymos at yandex dot ru. Upstream distributes language patterns under LGPL unless otherwise noted: https://github.com/bramstein/hyphenation-patterns. Package source: https://www.npmjs.com/package/hyphenation.ru.
- Golos Text 6.0.0 (Fontsource) — Copyright 2019 The Golos Text Project Authors, SIL Open Font License 1.1: https://scripts.sil.org/OFL. Cyrillic and Latin subsets are embedded in the editor, unmodified. Source: https://github.com/googlefonts/golos-text.
- GigaAM v4 — Sber, MIT. The optional aligner downloads its ONNX conversion on first use: https://huggingface.co/istupakov/gigaam-v4-onnx (pinned revision in experiments/auto-align/giga.py). Not bundled.
- w2v-bert-2.0-music-lyrics-ctc — mrfakename, MIT. The optional aligner downloads it on first use: https://huggingface.co/mrfakename/w2v-bert-2.0-music-lyrics-ctc (pinned revision in experiments/auto-align/song.py). Not bundled.

The Russian patterns are used without modification. The exact dependencies are recorded in package-lock.json; their readable source is installed in node_modules/hypher and node_modules/hyphenation.ru. To use modified or replacement patterns, install dependencies with `npm ci`, replace the relevant package source and rebuild with `npm run build` / `npm run desktop:build`. No service or account is needed for word splitting.
