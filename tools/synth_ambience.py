#!/usr/bin/env python3
"""Generate the ledgered CC0 ambience loop (original procedural synthesis).

Usage: pipeline/.venv/bin/python tools/synth_ambience.py [out.wav]
The loop is deterministic (fixed seed, fixed length) so reruns reproduce the
exact bytes recorded in engine/assets/ledger.json.
"""

from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "engine" / "assets" / "audio" / "ambience-oldtown.wav"
SR = 22050
SECONDS = 6.0
SEED = 20261225


def _onepole(x: np.ndarray, a: float) -> np.ndarray:
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc += a * (float(v) - acc)
        y[i] = acc
    return y


def _seamless(x: np.ndarray, fade: int) -> np.ndarray:
    y = x.copy()
    ramp = np.linspace(0.0, 1.0, fade)
    y[:fade] = x[:fade] * ramp + x[-fade:] * (1.0 - ramp)
    return y[:-fade]


def synth() -> tuple[np.ndarray, int]:
    rng = np.random.default_rng(SEED)
    n = int(SR * SECONDS)
    white = rng.standard_normal(n)
    low = _seamless(_onepole(white, 0.02), int(0.5 * SR))
    mid = _seamless(_onepole(white, 0.08), int(0.5 * SR))
    t = np.arange(len(low)) / SR
    env = 0.75 + 0.25 * np.sin(2 * np.pi * t / (len(low) / SR))
    bed = low * 2.2 + mid * 0.6
    hum = 0.06 * np.sin(2 * np.pi * 110 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.25 * t))
    sig = bed * env + hum
    sig = sig - sig.mean()
    sig = sig / max(1e-9, float(np.max(np.abs(sig)))) * 0.13
    pcm = np.clip(sig * 32767, -32768, 32767).astype("<i2")
    return pcm, SR


def main(argv: list[str]) -> int:
    out = Path(argv[1]) if len(argv) > 1 else OUT
    out.parent.mkdir(parents=True, exist_ok=True)
    pcm, sr = synth()
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())
    print(f"{out}: {out.stat().st_size} bytes, {len(pcm) / sr:.2f} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
