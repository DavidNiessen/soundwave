"""
The interface sounds a player hears all the time: short, dry and tactile, so they answer a press at
once and stay out of the way. A soft key click with a small tuned bar under it, in the key of the menu
theme (B minor / D major), so nothing clashes with the music underneath. (The sounds
around a song, the hold, the launch, pausing and the finale, stay with the orchestra: sfx.py.)

    python tools/audio/ui.py            -> apps/web/public/audio/sfx/*.ogg
    python tools/audio/ui.py select     only the named sounds
"""
from __future__ import annotations

import sys

import numpy as np
from scipy import signal

import synth
from orchestra import OUT, SR, _k_weight, db, highpass, limit, lowpass, midi, write

rng = np.random.default_rng(11)

# Loudest tenth of a second of each sound (dB, K-weighted).
LEVELS = {
    "move": -27.0,
    "count": -31.0,
    "tab": -21.0,
    "toggle-on": -20.5,
    "toggle-off": -21.5,
    "select": -18.0,
    "back": -19.5,
    "error": -17.0,
    "add": -17.0,
    "star": -15.5,
    "best": -11.5,
    "sticker-lift": -20.0,
    "sticker-stick": -16.0,
    "sticker-peel": -19.5,
    "sticker-turn": -25.0,
    "sticker-flip": -20.5,
    "sticker-shine": -22.0,
}


def t_(seconds: float) -> np.ndarray:
    return np.arange(int(seconds * SR)) / SR


def hz(note: str | float) -> float:
    return synth.hz(midi(note) if isinstance(note, str) else note)


def swept(f: np.ndarray) -> np.ndarray:
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def click(tone: float = 2600, seconds: float = 0.03) -> np.ndarray:
    """The key itself: a tick of noise through a narrow band, gone in a few milliseconds."""
    n = rng.standard_normal(int(seconds * SR))
    b = signal.butter(2, [tone * 0.6, tone * 1.7], "bandpass", fs=SR, output="sos")
    return signal.sosfilt(b, n * np.exp(-t_(seconds) / 0.0035)) * 0.9


def thump(top: float = 170, bottom: float = 75, seconds: float = 0.12) -> np.ndarray:
    """The press landing: a low knock that falls as it fades."""
    t = t_(seconds)
    return swept(bottom + (top - bottom) * np.exp(-t / 0.018)) * np.exp(-t / 0.035)


def bar(note: str | float, decay: float = 0.16, bright: float = 0.35) -> np.ndarray:
    """A small wooden bar: its note, and the overtones of a struck bar that die first."""
    f = hz(note)
    t = t_(decay * 6)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / decay)
    x += bright * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t / (decay * 0.22))
    x += bright * 0.4 * np.sin(2 * np.pi * f * 9.2 * t) * np.exp(-t / (decay * 0.08)) * (f * 9.2 < SR / 2.2)
    return x * np.minimum(1, t / 0.0015)


def bell(note: str | float, decay: float = 0.6) -> np.ndarray:
    """Glass over metal: two sines, one bending the other, softening as it rings."""
    f = hz(note)
    t = t_(decay * 5)
    x = np.sin(2 * np.pi * f * t + 1.4 * np.exp(-t / (decay * 0.3)) * np.sin(2 * np.pi * f * 3.5 * t)) * np.exp(-t / decay)
    x += 0.3 * np.sin(2 * np.pi * f * 2.003 * t) * np.exp(-t / (decay * 0.6))
    return x * np.minimum(1, t / 0.002)


def air(seconds: float, start: float, end: float, peak: float = 0.5) -> np.ndarray:
    """A breath of noise whose colour slides from `start` to `end` Hz, loudest at `peak` of the way."""
    n = int(seconds * SR)
    x = rng.standard_normal(n)
    out = np.zeros(n)
    size = 1024
    win = np.hanning(size)
    for i in range(0, n - size, size // 2):
        f = start * (end / start) ** (i / n)
        spec = np.fft.rfft(x[i : i + size] * win)
        freq = np.fft.rfftfreq(size, 1 / SR)
        out[i : i + size] += np.fft.irfft(spec * np.exp(-((np.log2(np.maximum(freq, 20) / f)) ** 2) / 0.7), size)
    p = np.linspace(0, 1, n)
    env = np.where(p < peak, p / peak, (1 - p) / (1 - peak)) ** 1.6
    return out * env * 1.5


def mix(*parts: tuple[float, float, np.ndarray] | tuple[float, float, np.ndarray, float]) -> np.ndarray:
    """Lays (start s, gain, sound, pan) on one stereo track."""
    end = max(int(p[0] * SR) + len(p[2]) for p in parts)
    out = np.zeros((end, 2))
    for p in parts:
        at = int(p[0] * SR)
        x = p[2] if p[2].ndim == 2 else np.stack([p[2], p[2]], axis=1)
        pan = p[3] if len(p) > 3 else 0.0
        out[at : at + len(x)] += x * p[1] * np.array([min(1, 1 - pan), min(1, 1 + pan)])
    return out


def room(x: np.ndarray, seconds: float = 0.22, wet_db: float = -15.0) -> np.ndarray:
    """A small, bright room round it, so it does not sound like a test tone."""
    n = int(seconds * SR)
    ir = rng.standard_normal((n, 2)) * np.exp(-np.arange(n) / (n / 5))[:, None]
    ir = lowpass(highpass(ir.astype(np.float32), 350), 7000)
    ir /= np.sqrt((ir**2).sum(axis=0))
    dry = np.concatenate([x, np.zeros((n, 2))])
    wet = np.stack([signal.fftconvolve(x[:, c], ir[:, c]) for c in (0, 1)], axis=1)
    out = dry
    out[: len(wet)] += wet[: len(dry)] * db(wet_db)
    return out


def stab(notes: list[str], seconds: float, cutoff: float = 2600) -> np.ndarray:
    """A chord hit by a synth, bright at the start and closing."""
    out = None
    for i, n in enumerate(notes):
        x = synth.pluck(midi(n), 0.9, bright=cutoff * 2, dull=cutoff / 3, decay=seconds, tone_decay=seconds / 4)
        x = x if x.ndim == 2 else np.stack([x, x], axis=1)
        if out is None or len(out) < len(x):
            out = x.copy() if out is None else np.pad(out, ((0, len(x) - len(out)), (0, 0))) + x
        else:
            out[: len(x)] += x
    return out


def move(k: int) -> np.ndarray:
    # The same tick each time, struck a little differently, so a long walk through a list never machine-guns.
    return room(mix((0, 0.5, click([2500, 2900, 2250][k])), (0, 0.55, bar("B5", 0.03, [0.2, 0.28, 0.15][k]))), 0.1, -18)


def peel(seconds: float, start: float, end: float, ticks: int) -> np.ndarray:
    """Glue letting go of paper: a breath of noise in small catches, closer together as it comes free."""
    x = air(seconds, start, end, 0.7)
    t = t_(seconds)[: len(x)]
    grip = np.full(len(x), 0.25)
    for at in seconds * (np.linspace(0.05, 1, ticks) ** 0.6) + rng.uniform(-0.004, 0.004, ticks):
        grip += (t >= at) * np.exp(-np.maximum(0, t - at) / 0.006)
    return x * grip


def slap() -> np.ndarray:
    """A flat hand on a sticker: the smack of the paper, wide and very short."""
    n = rng.standard_normal(int(0.07 * SR))
    b = signal.butter(2, [500, 5200], "bandpass", fs=SR, output="sos")
    return signal.sosfilt(b, n * np.exp(-t_(0.07) / 0.009)) * 0.9


def stick(k: int) -> np.ndarray:
    # Down it goes, and a thumb runs over it: three takes, each on another step of the chord.
    low, high = [("D5", "A5"), ("F#5", "B5"), ("A5", "D6")][k]
    return room(
        mix(
            (0, 0.35, air(0.07, 900, 2600, 0.8)),
            (0.06, 0.9, slap()),
            (0.06, 1.0, thump(210, 80, 0.14)),
            (0.065, 0.45, bar(low, 0.08)),
            (0.13, 0.3, air(0.13, 2400, 5200, 0.3), 0.15),
            (0.15, 0.6, bar(high, 0.16), 0.15),
        ),
        0.24,
    )


def shine(k: int) -> np.ndarray:
    """Light running over foil: silver, gold, holo, and the ink that glows, each with more in it."""
    notes = [["A6", "D7"], ["F#6", "A6", "D7"], ["D6", "A6", "B6", "F#7", "A7"], ["B5", "F#6", "C#7"]][k]
    step = [0.05, 0.05, 0.045, 0.1][k]
    spread = [(step * i, 0.4, bell(n, 0.28 + 0.05 * k), (-1) ** i * 0.5) for i, n in enumerate(notes)]
    return room(mix(*spread, (0, 0.25, air(0.25 + 0.06 * k, 5000, 11000, 0.3))), 0.5, -11)


SOUNDS = {
    "move-1": lambda: move(0),
    "move-2": lambda: move(1),
    "move-3": lambda: move(2),
    "count": lambda: mix((0, 1, click(3400, 0.02)), (0, 0.3, bar("D7", 0.008))),
    "select": lambda: room(mix((0, 0.8, click()), (0, 0.8, thump()), (0, 0.5, bar("D5", 0.07)), (0.045, 0.7, bar("A5", 0.12)))),
    "back": lambda: room(mix((0, 0.6, click(1700)), (0, 0.6, thump(140, 65)), (0, 0.5, bar("A5", 0.05, 0.2)), (0.05, 0.6, bar("D5", 0.1, 0.2)))),
    "tab": lambda: room(mix((0, 0.5, air(0.16, 700, 3200, 0.35)), (0.02, 0.6, click(2200)), (0.02, 0.6, bar("F#5", 0.08)))),
    "toggle-on": lambda: room(mix((0, 0.9, click(2100)), (0, 0.5, bar("E5", 0.04)), (0.05, 0.6, click(3000)), (0.05, 0.7, bar("B5", 0.08)))),
    "toggle-off": lambda: room(mix((0, 0.9, click(3000)), (0, 0.5, bar("B5", 0.04)), (0.05, 0.6, click(1800)), (0.05, 0.7, bar("E5", 0.08, 0.2)))),
    "error": lambda: room(
        mix((0, 1, thump(200, 90, 0.16)), (0, 0.6, bar("F4", 0.09, 0.15)), (0.11, 1, thump(180, 75, 0.2)), (0.11, 0.7, bar("E4", 0.14, 0.15)))
    ),
    "add": lambda: room(
        mix(
            (0, 0.8, swept(260 + 700 * (t_(0.07) / 0.07) ** 2) * np.hanning(len(t_(0.07)))),
            (0.05, 0.6, click()),
            (0.05, 0.6, bar("D5", 0.08), -0.2),
            (0.1, 0.6, bar("F#5", 0.09)),
            (0.15, 0.8, bar("A5", 0.2), 0.2),
        ),
        0.35,
    ),
    "best": lambda: best(),
    # A sticker coming off its sheet, going on, coming off again, being turned, and turned over.
    "sticker-lift": lambda: room(mix((0, 0.9, peel(0.17, 900, 5200, 9)), (0.16, 0.35, click(3200)), (0.16, 0.5, bar("A5", 0.09)))),
    "sticker-peel": lambda: room(mix((0, 1.0, peel(0.21, 3800, 1100, 11)), (0.2, 0.6, thump(150, 70)), (0.2, 0.45, bar("D5", 0.07, 0.2)))),
    "sticker-turn-1": lambda: room(mix((0, 0.5, click(1900)), (0, 0.5, air(0.05, 1500, 2600)), (0.01, 0.3, bar("D6", 0.025))), 0.1, -18),
    "sticker-turn-2": lambda: room(mix((0, 0.5, click(2200)), (0, 0.5, air(0.05, 1700, 2900)), (0.01, 0.3, bar("E6", 0.025))), 0.1, -18),
    "sticker-flip": lambda: room(
        mix((0, 0.8, air(0.2, 600, 3600, 0.6), -0.2), (0.17, 0.6, slap()), (0.17, 0.5, thump(170, 80)), (0.175, 0.4, bar("F#5", 0.07), 0.2))
    ),
    **{f"sticker-stick-{k + 1}": (lambda k=k: stick(k)) for k in range(3)},
    **{f"sticker-shine-{k + 1}": (lambda k=k: shine(k)) for k in range(4)},
    **{f"star-{k + 1}": (lambda k=k: star(k)) for k in range(5)},
}


def star(k: int) -> np.ndarray:
    note = ["D5", "F#5", "A5", "D6", "F#6"][k]
    parts = [(0, 0.8, click(2400 + 300 * k)), (0, 0.9, thump(190 + 12 * k, 80)), (0, 0.8, bell(note, 0.22 + 0.05 * k)), (0, 0.4, bar(note, 0.1))]
    if k == 4:
        # The fifth opens into the whole chord.
        parts += [(0.03 * i, 0.35, bell(n, 0.55), (-1) ** i * 0.4) for i, n in enumerate(["D6", "A6", "D7"], 1)]
        parts += [(0, 0.5, air(0.5, 3000, 9000, 0.15))]
    return room(mix(*parts), 0.5, -12)


def best() -> np.ndarray:
    """A new best: a run up, and the chord it was heading for."""
    run = [(0.07 * i, 0.5, bar(n, 0.12), (-1) ** i * 0.3) for i, n in enumerate(["D5", "F#5", "A5", "B5", "D6", "F#6"])]
    hit = 0.46
    return room(
        mix(
            (0, 0.5, air(0.5, 500, 6500, 0.92)),
            *run,
            (hit, 1.0, np.asarray(synth.boom(1.0, top=110, bottom=44, length=1.1))),
            (hit, 0.9, stab(["D4", "A4", "D5", "F#5", "A5"], 0.9, 4200)),
            (hit, 0.7, air(1.1, 8000, 3000, 0.04)),
            *[(hit + 0.09 * i, 0.4, bell(n, 0.5), (-1) ** i * 0.45) for i, n in enumerate(["A6", "D7", "F#6", "A6", "D7"])],
        ),
        1.1,
        -9,
    )


def loudest(x: np.ndarray) -> float:
    y = (_k_weight(x.astype(np.float64)) ** 2).sum(axis=1)
    k = int(0.1 * SR)
    c = np.concatenate(([0.0], np.cumsum(np.pad(y, (0, max(0, k + 1 - len(y)))))))
    return float(-0.691 + 10 * np.log10((c[k:] - c[:-k]).max() / k + 1e-12))


def main():
    only = sys.argv[1:]
    for name, make in SOUNDS.items():
        if only and not any(name.startswith(a) for a in only):
            continue
        x = make().astype(np.float32)
        env = np.abs(x).max(axis=1)
        live = np.nonzero(env > env.max() * db(-60))[0]
        x = x[: live[-1] + 1]
        f = min(len(x), int(0.02 * SR))
        x[-f:] *= (np.linspace(1, 0, f, dtype=np.float32) ** 2)[:, None]
        family = name.rsplit("-", 1)[0] if name[-1].isdigit() else name
        x = x * db(LEVELS[family] - loudest(x))
        if np.abs(x).max() > db(-1.0):
            x = limit(x, ceiling_db=-1.0, lookahead=0.002, release=0.05)
        write(OUT / "sfx" / f"{name}.ogg", x.astype(np.float32), quality=0.7)
        print(f"{name:12s} {len(x) / SR:5.2f} s  loudest {loudest(x):6.1f}  peak {20 * np.log10(np.abs(x).max()):5.1f} dBFS")


if __name__ == "__main__":
    main()
