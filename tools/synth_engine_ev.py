#!/usr/bin/env python3
"""Generate the ledgered electric-drive whine loop (procedural synthesis).

Usage: python3 tools/synth_engine_ev.py [out.wav]
The loop is deterministic (fixed seed, fixed length) so reruns reproduce the
exact bytes recorded in engine/assets/ledger.json. The tone models an electric
motor/inverter whine at a nominal 180 Hz fundamental; the game scales its
playbackRate with the vehicle's pitch profile.
"""

from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "engine" / "assets" / "audio" / "engine-ev-whine.wav"
SR = 22050
SECONDS = 2.0
SEED = 20261226
BASE_HZ = 180.0


def synth() -> tuple[np.ndarray, int]:
    rng = np.random.default_rng(SEED)
    n = int(SR * SECONDS)
    t = np.arange(n) / SR
    period = SECONDS
    # Every component completes a whole number of cycles in the loop, so the
    # last sample joins the first without a click or phase jump.
    mod = np.sin(2 * np.pi * 4 * t / period)
    parts: list[tuple[float, float, float]] = [
        # (multiple of base, amplitude, phase-modulation depth)
        (0.5, 0.16, 0.05),
        (1.0, 0.58, 0.22),
        (2.0, 0.26, 0.12),
        (3.0, 0.11, 0.08),
        (4.0, 0.055, 0.05),
        (6.0, 0.085, 0.05),
        (9.0, 0.052, 0.035),
        (12.0, 0.032, 0.025),
        (21.0, 0.016, 0.015),
    ]
    sig = np.zeros(n)
    for mul, amp, depth in parts:
        f = BASE_HZ * mul
        phase = 2 * np.pi * f * t + depth * mod
        sig += amp * np.sin(phase)
    # Subtle low inverter hum plus a narrowband air-like hiss, both generated
    # circularly so the loop stays seamless.
    sig += 0.045 * np.sin(2 * np.pi * 45 * t)
    noise = rng.standard_normal(n)
    spec = np.fft.rfft(noise)
    freqs = np.fft.rfftfreq(n, 1 / SR)
    band = ((freqs >= 420) & (freqs <= 2200)).astype(float)
    # Soft edges avoid ringing in the filtered noise.
    band = np.convolve(band, np.ones(31) / 31, mode="same")
    noise = np.fft.irfft(spec * band, n)
    noise /= max(1e-9, float(np.sqrt(np.mean(noise * noise))))
    sig += 0.035 * noise
    sig -= sig.mean()
    sig = sig / max(1e-9, float(np.max(np.abs(sig)))) * 0.78
    pcm = np.clip(sig * 32767, -32768, 32767).astype("<i2")
    return pcm, SR


def main(argv: list[str]) -> int:
    out = Path(argv[1]) if len(argv) > 1 else OUT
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
