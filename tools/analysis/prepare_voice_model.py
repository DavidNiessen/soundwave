"""Makes the singing pitch model file from SwiftF0 (github.com/lars76/swift-f0, MIT).

    pip install --no-deps swift-f0==0.3.0 && pip install onnx onnxruntime numpy
    python tools/analysis/prepare_voice_model.py apps/web/public/models/swift-f0/swift-f0.onnx

The network and its weights stay as published in the `swift-f0` package. Three things around them
change, so that the browser's runtime and the desktop app (src-tauri/src/models.rs, which passes
float32 tensors only) run the same file:

  - the range of pitches looked for is fixed to a singer's (65 to 1100 Hz, C2 to C6);
  - the last few steps, which turn the scores into a pitch in float64, are done in float32 (the
    browser's runtime has no float64), which moves no pitch by more than a hundredth of a percent;
  - the input has a fixed length, one window (packages/analysis/src/pitch/voiceModel.ts cuts the song).

Graph:
  input    audio       [1, 485376]  mono, 16 kHz
  outputs  pitch       [1, 1896]    Hz, one every 256 samples (16 ms)
           confidence  [1, 1896]    0..1, voiced from 0.5
"""

from __future__ import annotations

import sys
from importlib.util import find_spec
from pathlib import Path

import numpy as np
import onnx
import onnxruntime
from onnx import TensorProto, helper, numpy_helper

FRAMES = 1896
HOP = 256
RANGE = {"fmin": 65.0, "fmax": 1100.0}


def main(out: Path) -> None:
    spec = find_spec("swift_f0")
    if spec is None or spec.origin is None:
        raise SystemExit("swift-f0 is not installed")
    source = Path(spec.origin).with_name("model.onnx")
    model = onnx.load(source)
    graph = model.graph

    for name, hz in RANGE.items():
        graph.initializer.append(numpy_helper.from_array(np.array(hz, dtype=np.float32), name))
    del graph.input[:]
    graph.input.append(helper.make_tensor_value_info("audio", TensorProto.FLOAT, [1, FRAMES * HOP]))
    for tensor in graph.initializer:
        if tensor.data_type == TensorProto.DOUBLE:
            tensor.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(tensor).astype(np.float32), tensor.name))
    for node in graph.node:
        for attribute in node.attribute:
            if node.op_type == "Cast" and attribute.name == "to" and attribute.i == TensorProto.DOUBLE:
                attribute.i = TensorProto.FLOAT
    del graph.output[:]
    for name in ("pitch", "confidence"):
        graph.output.append(helper.make_tensor_value_info(name, TensorProto.FLOAT, [1, FRAMES]))
    del graph.value_info[:]
    onnx.checker.check_model(model)
    out.parent.mkdir(parents=True, exist_ok=True)
    onnx.save(model, out)

    # The same answers as the published model, on a gliding tone in noise.
    t = np.arange(FRAMES * HOP) / 16000
    noise = np.random.default_rng(1).normal(0, 0.01, t.size)
    audio = (0.3 * np.sin(2 * np.pi * (150 * t + 4 * t**2)) + noise).astype(np.float32)[None]
    scalars = {name: np.asarray(hz, dtype=np.float32) for name, hz in RANGE.items()}
    want = onnxruntime.InferenceSession(str(source)).run(["pitch", "confidence"], {"audio": audio, **scalars})
    got = onnxruntime.InferenceSession(str(out)).run(["pitch", "confidence"], {"audio": audio})
    for a, b in zip(want, got):
        assert np.allclose(a, b, rtol=1e-4, atol=1e-4)
    print(f"{out}: {out.stat().st_size} bytes, answers as published")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
