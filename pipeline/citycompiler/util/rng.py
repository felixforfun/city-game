"""Deterministic hashing and random-number helpers (mirrors engine/src/core)."""

from __future__ import annotations

from typing import Callable

_FNV_OFFSET = 0x811C9DC5
_FNV_PRIME = 0x01000193
_MASK32 = 0xFFFFFFFF


def fnv1a32(text: str) -> int:
    """32-bit FNV-1a hash of the UTF-8 encoded text."""
    hash_value = _FNV_OFFSET
    for byte in text.encode("utf-8"):
        hash_value ^= byte
        hash_value = (hash_value * _FNV_PRIME) & _MASK32
    return hash_value


def mulberry32(seed: int) -> Callable[[], float]:
    """Return a generator of floats in [0, 1), identical to the TS version."""
    state = seed & _MASK32

    def rng() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & _MASK32
        t = state
        t = ((t ^ (t >> 15)) * (t | 1)) & _MASK32
        t = (t ^ ((t + (((t ^ (t >> 7)) * (t | 61)) & _MASK32)) & _MASK32)) & _MASK32
        return ((t ^ (t >> 14)) & _MASK32) / 4294967296

    return rng


def seeded(seed: int, element_id: str) -> Callable[[], float]:
    """Per-element generator: mulberry32 over FNV-1a-32 of "<seed>|<elementId>"."""
    return mulberry32(fnv1a32(f"{seed}|{element_id}"))
