# Models

The neural models the game uses are kept in this repository, not fetched from package registries at install time.

| Model | Where | What it is | Terms |
|---|---|---|---|
| Stem separation | `models/htdemucs/htdemucs-v2.onnx` (93 MB) | Demucs `htdemucs` (Défossez, Rouard, Massa; Meta), exported to ONNX by `tools/analysis/export_stem_model.py --prepared` with the transform left to the game, the weights stored as float16, the attention computed in slices and the graph optimized ahead of time (the game opens it unoptimized on a graphics card, which needs far less memory). Games from before it read `htdemucs-v1.onnx` at its own pinned commit. | The Demucs code is MIT. Its authors state that the licence of the weights is not clear, because part of the training music was only cleared for research. |
| Note transcription | `apps/web/public/models/basic-pitch/nmp.onnx` (0.2 MB) | Spotify's Basic Pitch as ONNX, as shipped in the `basic-pitch` 0.4.0 Python package (`saved_models/icassp_2022/nmp.onnx`). | Apache-2.0 |
| Note transcription, TensorFlow.js | `models/basic-pitch-tfjs/` (0.9 MB) | The same network as shipped in `@spotify/basic-pitch` 1.0.1, used only by the offline tooling in `tools/charts/`. | Apache-2.0 |
| Singing pitch | `apps/web/public/models/swift-f0/swift-f0.onnx` (0.1 MB) | SwiftF0 (Lars Nieradzik), as shipped in the `swift-f0` 0.3.0 Python package, made by `tools/analysis/prepare_voice_model.py` to run in the browser: single precision throughout, a singer's range and one window at a time. | MIT |
| Beats and bars | `apps/web/public/models/beat-this/small0.onnx` (10 MB) | Beat This (Foscarin, Schlüter, Widmer; JKU Linz), its `small0` checkpoint, exported to ONNX by `tools/analysis/export_beat_model.py` with the spectrogram left to the game. | Code and weights are MIT. Its authors note that some of the training recordings are copyrighted or under limited Creative Commons licences. |

The transcription, singing and beat models are served with the game (the ONNX files; the TensorFlow.js copy is not served). The stem model is too large for that: the game downloads it once, on first launch, from this folder on GitHub, read at a fixed commit. `apps/web/src/analysis/separation/model.ts` holds that commit and the size and SHA-256 the download is checked against.

After re-exporting the stem model, commit it, then give it a new id in `apps/web/src/analysis/separation/model.ts` along with the new commit, size and SHA-256 (a game already installed keeps reading the file it knows).
