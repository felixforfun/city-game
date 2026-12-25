#!/usr/bin/env python3
"""A7.4-thin deterministic shot generation and Playwright sheet capture."""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
ERROR = "A7.4 shots:"


def fail(message: str) -> None:
    raise SystemExit(f"{ERROR} {message}")


def load_inputs(city: str) -> tuple[Path, dict[str, Any], dict[str, Any], dict[str, Any]]:
    base = (ROOT / "cities" / city).resolve()
    if not base.is_relative_to(ROOT / "cities"):
        fail("city must be a city-pack directory name")
    paths = (base / "city.yaml", base / "content" / "world.json",
             base / "content" / "landmarks.json")
    missing = [str(p.relative_to(ROOT)) for p in paths if not p.is_file()]
    if missing:
        fail("missing inputs: " + ", ".join(missing))
    try:
        import yaml
        config = yaml.safe_load(paths[0].read_text(encoding="utf-8"))
        world = json.loads(paths[1].read_text(encoding="utf-8"))
        landmarks = json.loads(paths[2].read_text(encoding="utf-8"))
    except Exception as exc:
        fail(f"cannot read city inputs: {exc}")
    if not isinstance(config, dict) or not isinstance(world, dict) or not isinstance(landmarks, dict):
        fail("city config and content inputs must be objects")
    return base, config, world, landmarks


def seeded(seed: int, shot_id: str) -> float:
    """Stable [0,1] value keyed by the configured seed and semantic shot id."""
    digest = hashlib.sha256(f"{seed}:{shot_id}".encode()).digest()
    return int.from_bytes(digest[:8], "big") / (2**64 - 1)


def _terrain_height(base: Path, x: float, z: float, chunk: float) -> float | None:
    """Sample generated terrain (build/work/terrain_raw) when present."""
    try:
        import numpy as np
    except ImportError:
        return None
    ix, iz = math.floor(x / chunk), math.floor(z / chunk)
    path = base / "build" / "work" / "terrain_raw" / f"c_{ix}_{iz}.npy"
    if not path.is_file():
        return None
    try:
        grid = np.load(path)
        n = grid.shape[0] - 1
        if n <= 0 or grid.shape[1] != grid.shape[0]:
            return None
        u = min(n, max(0, int(round((x - ix * chunk) / chunk * n))))
        v = min(n, max(0, int(round((z - iz * chunk) / chunk * n))))
        value = float(grid[v, u])
        return value if math.isfinite(value) else None
    except Exception:
        return None


def _road_edges(base: Path, bounds: tuple[float, float, float, float]):
    """Named/usable road segments inside the box for street-level framing."""
    path = base / "build" / "roads.graph.json"
    if not path.is_file():
        return []
    try:
        graph = json.loads(path.read_text(encoding="utf-8"))
        edges = graph.get("edges", []) if isinstance(graph, dict) else []
    except Exception:
        return []
    x0, z0, x1, z1 = bounds
    out = []
    for edge in edges:
        pts = edge.get("points") or []
        if not isinstance(pts, list) or len(pts) < 2:
            continue
        if not all(isinstance(p, list) and len(p) >= 2 for p in pts):
            continue
        if not any(x0 <= p[0] <= x1 and z0 <= p[1] <= z1 for p in pts):
            continue
        out.append(pts)
    return out


def _nearest_on_edges(edges, x: float, z: float):
    best = None
    best_d = float("inf")
    for pts in edges:
        for a, b in zip(pts, pts[1:]):
            ax, az, bx, bz = float(a[0]), float(a[1]), float(b[0]), float(b[1])
            dx, dz = bx - ax, bz - az
            l2 = dx * dx + dz * dz
            t = 0.0 if l2 <= 0 else max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2))
            px, pz = ax + t * dx, az + t * dz
            d = (x - px) ** 2 + (z - pz) ** 2
            if d < best_d:
                best_d = d
                best = (px, pz, dx, dz)
    return best


def generate(city: str, area: str) -> list[dict[str, Any]]:
    base, config, world, landmarks = load_inputs(city)
    if not area.startswith("box:") or not area[4:]:
        fail("--generate supports box:<name> in A7.4-thin")
    box_name = area[4:]
    box = (config.get("boxes") or {}).get(box_name)
    bounds = box.get("frame_bbox") if isinstance(box, dict) else None
    if not isinstance(bounds, list) or len(bounds) != 4:
        fail(f"city.yaml has no valid boxes.{box_name}.frame_bbox")
    try:
        x0, z0, x1, z1 = (float(v) for v in bounds)
    except (TypeError, ValueError):
        fail("box frame_bbox must contain four numbers")
    if not all(math.isfinite(v) for v in (x0, z0, x1, z1)) or x1 <= x0 or z1 <= z0:
        fail("box frame_bbox bounds are invalid")
    if not isinstance(world.get("spawns", []), list) or not isinstance(landmarks.get("landmarks", []), list):
        fail("world.json spawns and landmarks.json landmarks must be arrays")
    seed = int(config.get("seed", 0))
    frame = config.get("frame") or {}
    chunk = frame.get("chunk_size_m", 250) if isinstance(frame, dict) else 250
    try:
        chunk = float(chunk)
    except (TypeError, ValueError):
        chunk = 250.0
    if not math.isfinite(chunk) or chunk <= 0:
        chunk = 250.0
    bounds = (x0, z0, x1, z1)
    edges = _road_edges(base, bounds)
    shots = []
    # Eight deterministic street-height viewpoints sampled strictly inside the configured box.
    for index in range(8):
        shot_id = f"{box_name}-{index + 1:02d}"
        u = 0.12 + seeded(seed, shot_id + ":x") * 0.76
        v = 0.12 + seeded(seed, shot_id + ":z") * 0.76
        x, z = x0 + (x1 - x0) * u, z0 + (z1 - z0) * v
        angle = seeded(seed, shot_id + ":heading") * math.tau
        tx, tz = x + math.sin(angle) * 18, z + math.cos(angle) * 18
        if edges:
            hit = _nearest_on_edges(edges, x, z)
            if hit is not None:
                px, pz, dx, dz = hit
                length = math.hypot(dx, dz)
                if length > 1e-3:
                    dx, dz = dx / length, dz / length
                    sign = -1.0 if seeded(seed, shot_id + ":dir") < 0.5 else 1.0
                    x, z = px, pz
                    tx, tz = x + sign * dx * 18, z + sign * dz * 18
                    if not (x0 <= tx <= x1 and z0 <= tz <= z1):
                        tx, tz = x - sign * dx * 18, z - sign * dz * 18
        y = _terrain_height(base, x, z, chunk)
        ty = _terrain_height(base, tx, tz, chunk)
        pos_y = round((y if y is not None else 0.0) + 1.7, 3)
        target_y = round((ty if ty is not None else (y if y is not None else 0.0)) + 1.5, 3)
        shots.append({
            "id": shot_id,
            "pos": [round(x, 3), pos_y, round(z, 3)],
            "target": [round(tx, 3), target_y, round(tz, 3)],
            "fov": 68,
        })
    qa = base / "qa"
    qa.mkdir(parents=True, exist_ok=True)
    (qa / "shots.json").write_text(json.dumps({"shots": shots}, indent=2) + "\n", encoding="utf-8")
    bench = {"path": [{"pos": shot["pos"], "target": shot["target"]} for shot in shots]}
    (qa / "bench-path.json").write_text(json.dumps(bench, indent=2) + "\n", encoding="utf-8")
    print(f"{ERROR} generated {len(shots)} shots for {area} -> {qa / 'shots.json'}")
    return shots


def capture(city: str, set_name: str) -> None:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", set_name):
        fail("set name must contain only letters, digits, hyphens or underscores")
    base, _, _, _ = load_inputs(city)
    shots_file = base / "qa" / "shots.json"
    if not shots_file.is_file():
        fail(f"{shots_file.relative_to(ROOT)} is missing; run --generate first")
    try:
        data = json.loads(shots_file.read_text(encoding="utf-8"))
        shots = data.get("shots", data) if isinstance(data, dict) else data
        if not isinstance(shots, list) or not shots:
            raise ValueError("shots must be a non-empty array")
        for shot in shots:
            if not isinstance(shot, dict) or not isinstance(shot.get("id"), str):
                raise ValueError("each shot needs an id")
    except Exception as exc:
        fail(f"invalid shots.json: {exc}")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        fail("Playwright is missing; install engine dependencies and Chromium")
    output = base / "qa" / "sheets"
    images = base / "qa" / "shots" / set_name
    output.mkdir(parents=True, exist_ok=True)
    images.mkdir(parents=True, exist_ok=True)
    server = None
    url = os.environ.get("CITYGAME_DEV_URL", "http://127.0.0.1:5173")
    try:
        try:
            urllib.request.urlopen(url, timeout=2).close()
        except (urllib.error.URLError, TimeoutError, OSError):
            server = subprocess.Popen(
                ["npm", "--prefix", "engine", "run", "dev", "--", "--host", "127.0.0.1"],
                cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            for _ in range(60):
                try:
                    urllib.request.urlopen(url, timeout=2).close()
                    break
                except (urllib.error.URLError, TimeoutError, OSError):
                    if server.poll() is not None:
                        fail("Vite dev server exited before becoming ready")
                    time.sleep(1)
            else:
                fail("Vite dev server did not become ready at " + url)
        with sync_playwright() as playwright:
            try:
                browser = playwright.chromium.launch(headless=True)
            except Exception as exc:
                fail(f"Chromium launch failed: {exc}")
            page = browser.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
            captions = []
            for shot in shots:
                shot_id = shot["id"]
                if not re.fullmatch(r"[A-Za-z0-9_-]+", shot_id):
                    fail(f"unsafe shot id: {shot_id!r}")
                page.goto(f"{url}/?city={city}&shot={shot_id}&debug=1", wait_until="domcontentloaded")
                try:
                    page.wait_for_function("document.title === 'SHOT_READY'", timeout=120000)
                except Exception as exc:
                    fail(f"shot {shot_id} did not reach SHOT_READY: {exc}")
                filename = f"{shot_id}.png"
                page.screenshot(path=str(images / filename), full_page=False)
                captions.append((shot_id, filename))
            browser.close()
        try:
            from PIL import Image, ImageDraw
        except ImportError:
            fail("Pillow is missing; install pipeline dependencies to compose the sheet")
        thumb_w, thumb_h, label_h, cols = 480, 270, 42, 2
        rows = math.ceil(len(captions) / cols)
        sheet = Image.new("RGB", (cols * thumb_w, rows * (thumb_h + label_h)), "#20242b")
        draw = ImageDraw.Draw(sheet)
        for i, (caption, filename) in enumerate(captions):
            image = Image.open(images / filename).convert("RGB")
            image.thumbnail((thumb_w, thumb_h))
            x, y = (i % cols) * thumb_w, (i // cols) * (thumb_h + label_h)
            sheet.paste(image, (x, y))
            draw.text((x + 12, y + thumb_h + 12), caption, fill="white")
        sheet.save(output / f"{set_name}.png")
        cards = "".join(
            f'<figure><img src="../shots/{html.escape(set_name)}/{html.escape(name)}" '
            f'alt="{html.escape(caption)}"><figcaption>{html.escape(caption)}</figcaption></figure>'
            for caption, name in captions
        )
        document = ("<!doctype html><meta charset=utf-8><title>Shot sheet</title>"
                    "<style>body{font:16px sans-serif;background:#20242b;color:white}"
                    "main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}"
                    "img{width:100%;height:auto}figure{margin:0}figcaption{padding:8px}</style>"
                    f"<h1>{html.escape(city)} — {html.escape(set_name)}</h1><main>{cards}</main>")
        (output / f"{set_name}.html").write_text(document + "\n", encoding="utf-8")
        print(f"{ERROR} captured {len(captions)} shots -> {output / (set_name + '.png')}")
    finally:
        if server is not None:
            server.terminate()
            server.wait(timeout=10)


def main() -> int:
    parser = argparse.ArgumentParser(description="A7.4-thin shot generator and sheet capture")
    parser.add_argument("city")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--generate", metavar="AREA")
    mode.add_argument("--set", dest="set_name")
    args = parser.parse_args()
    if args.generate:
        generate(args.city, args.generate)
    else:
        capture(args.city, args.set_name)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception as exc:
        fail(str(exc))
