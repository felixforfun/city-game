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
OUT_HARBOR = ROOT / "engine" / "assets" / "audio" / "ambience-harbor.wav"
SR = 22050
SECONDS = 6.0
HARBOR_SECONDS = 24.0
SEED = 20261225
HARBOR_SEED = 20261226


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


def _bandpass(white: np.ndarray, lo: float, hi: float) -> np.ndarray:
    """Cheap two-stage smoothed noise approximating a band-limited murmur."""
    slow = _onepole(white, lo)
    fast = _onepole(white, hi)
    return fast - slow


def _loop_noise(rng: np.random.Generator, n: int, a: float, fade: int) -> np.ndarray:
    """One-pole filtered noise wrapped to exactly n samples without a seam."""
    x = _onepole(rng.standard_normal(n + fade), a)
    y = x[:n].copy()
    ramp = np.linspace(0.0, 1.0, fade)
    y[:fade] = x[:fade] * ramp + x[n:n + fade] * (1.0 - ramp)
    return y


def _loop_bandpass(
    rng: np.random.Generator, n: int, lo: float, hi: float, fade: int,
) -> np.ndarray:
    x = _bandpass(rng.standard_normal(n + fade), lo, hi)
    y = x[:n].copy()
    ramp = np.linspace(0.0, 1.0, fade)
    y[:fade] = x[:fade] * ramp + x[n:n + fade] * (1.0 - ramp)
    return y


def synth_harbor() -> tuple[np.ndarray, int]:
    """24 s seamless harbor loop: water lapping leads, a soft crowd murmur
    sits behind it and a few distant low-passed gulls call across the basin."""
    rng = np.random.default_rng(HARBOR_SEED)
    n = int(SR * HARBOR_SECONDS)
    t = np.arange(n) / SR
    fade = int(1.2 * SR)
    # Water lapping: two low-passed noise layers with slow periodic swell.
    swell = 0.62 + 0.38 * np.sin(2 * np.pi * 2 * t / HARBOR_SECONDS + 0.4)
    lap_low = _loop_noise(rng, n, 0.012, fade)
    lap_mid = _loop_noise(rng, n, 0.045, fade)
    lap_mid *= 0.55 + 0.45 * np.sin(2 * np.pi * 5 * t / HARBOR_SECONDS + 1.1)
    lap = lap_low * 1.9 * swell + lap_mid * 0.85 * swell
    # Crowd babble: soft band-limited voices with periodic syllable envelopes.
    murmur = np.zeros(n)
    for k, (lo, hi, cycles, phase, gain) in enumerate([
        (0.03, 0.11, 78, 0.2, 0.5),
        (0.045, 0.16, 104, 1.4, 0.42),
        (0.022, 0.09, 61, 2.3, 0.4),
        (0.055, 0.19, 127, 3.1, 0.3),
    ]):
        voice = _loop_bandpass(rng, n, lo, hi, fade)
        mod = 0.5 + 0.5 * np.sin(2 * np.pi * cycles * t / HARBOR_SECONDS + phase)
        gate = np.clip((mod - 0.42) * 3.2, 0.0, 1.0)
        murmur += voice * gate * gain
    # Distant gulls: four varied calls, low-passed and softened with a short
    # echo so they sit across the water rather than in the listener's ear.
    gulls = np.zeros(n)
    calls = [
        (2.35, 0.62, 1580.0, 940.0, 0.52),
        (7.90, 0.38, 1760.0, 1180.0, 0.36),
        (13.45, 0.70, 1460.0, 860.0, 0.58),
        (19.60, 0.46, 1690.0, 1040.0, 0.42),
    ]
    for start, dur, f_hi, f_lo, amp in calls:
        a = int(start * SR)
        m = int(dur * SR)
        if a + m >= n:
            continue
        tt = np.arange(m) / SR
        u = tt / dur
        f = f_hi + (f_lo - f_hi) * (u ** 0.7) + 38.0 * np.sin(2 * np.pi * 24.0 * tt)
        phase = 2 * np.pi * np.cumsum(f) / SR
        tone = (
            np.sin(phase) * 0.72
            + np.sin(phase * 2.0) * 0.18
            + np.sin(phase * 3.0) * 0.06
        )
        env = np.minimum(1.0, tt / 0.05) * np.exp(-3.0 * u) * (1.0 - u ** 3)
        call = _onepole((tone + rng.standard_normal(m) * 0.08) * env * amp, 0.22)
        gulls[a:a + m] += call
        echo = int(0.19 * SR)
        if a + m + echo < n:
            gulls[a + echo:a + m + echo] += call * 0.24
    sig = lap * 0.9 + murmur * 0.22 + gulls * 0.38
    sig = sig - sig.mean()
    # Soft-limit rather than hard clip so gull transients stay pleasant.
    sig = np.tanh(sig * 1.1) / 1.1
    sig = sig / max(1e-9, float(np.max(np.abs(sig)))) * 0.10
    pcm = np.clip(sig * 32767, -32768, 32767).astype("<i2")
    return pcm, SR

def main(argv: list[str]) -> int:
    mode = "oldtown"
    out_arg = None
    for arg in argv[1:]:
        if arg == "harbor":
            mode = "harbor"
        else:
            out_arg = arg
    if mode == "harbor":
        out = Path(out_arg) if out_arg else OUT_HARBOR
        pcm, sr = synth_harbor()
    else:
        out = Path(out_arg) if out_arg else OUT
        pcm, sr = synth()
    out.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())
    print(f"{out}: {out.stat().st_size} bytes, {len(pcm) / sr:.2f} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
