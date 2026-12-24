"""Overpass network helper (A1.1 box command; A1.2 adds the full adapter)."""

from __future__ import annotations

import time

import requests

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def user_agent() -> str:
    from citycompiler.config import ROOT

    contact = ""
    env = ROOT / ".env"
    if env.is_file():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("CONTACT="):
                contact = line.partition("=")[2].strip()
                break
    return f"citygame-compiler/0.1 ({contact or 'homelab project'})"


def query(ql: str, timeout: float = 60.0) -> str:
    """POST a query and return the raw response body; fallback endpoints, backoff."""
    last_exc: Exception | None = None
    for attempt in range(3):
        url = ENDPOINTS[attempt % len(ENDPOINTS)]
        try:
            resp = requests.post(url, data={"data": ql}, timeout=timeout,
                                 headers={"User-Agent": user_agent()})
            resp.raise_for_status()
            return resp.text
        except requests.RequestException as exc:  # rate limit or hiccup -> backoff
            last_exc = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"overpass query failed after retries: {last_exc}")
