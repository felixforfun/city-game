# STATUS

track: A (engine) + first-city intake      phase file: playbook/track-a-engine/A3-player-physics-car.md
Read `HANDOVER.md` first (position, environment quirks, what is verified). Full verbose log of the first agent: `docs/archive/STATUS-agent-log-2026-12-24.md`.

## Current task
**Next card in order: B0 for Lindau (finish), then AS (vertical slice).** See HANDOVER.md §Next steps. A3.5 (tuning track) is parked: it needs a browser and the human's hands.
Plan: (1) human/homelab runs the networked steps in `cities/lindau/README.md`; (2) on return: AS.0 slice box, AS.1 world in the browser.

## Waiting
- WAITING FOR HUMAN: run the networked Lindau steps (`cities/lindau/README.md` steps 1–5) on a machine with internet + `osmium-tool`; manual LoD2/DGM1 tile download from geodaten.bayern.de.
- WAITING FOR HUMAN (nice to have): a faster browser for the agent. Today: Playwright's Chromium does not run in the Alpine/musl container; the first agent used a sidecar Chrome over CDP (relay `city-dev-relay`, ~4 fps) which is enough for screenshots and deterministic checks but not real-time play. A Debian/Ubuntu container or host Chromium removes this limit.
- G0 lindau decisions given 2026-12-24 (island, desktop, stylized_real, on_foot+car+boat, de+en); frame NOT frozen yet (needs real data).

## Blocked
none

## Done (newest first)
- DONE review+fixes 2026-12-24 — clean-state `task.py check` green (191 pytest, 115 vitest, lint, typecheck, build). Fixed: hermetic pytest (`conftest.py` rebuilds the fixture build), `fetch` implemented (+7 tests), `qa` command, `build` auto-runs districts, `init` default adapters, `task.py city/dev` wired and stubs exit 2, guard hit in an engine comment. Details: REVIEW.md, PLAYBOOK_FEEDBACK.md.
- DONE B0 (offline part) lindau — `cities/lindau/city.yaml` valid; frame proposal, sources, G0 answers; networked steps listed in its README.
- DONE A3.6 vehicle variants — taxi, van, classic_car, bus, tractor; `tests/vehicle-variants.test.ts` runs the table per definition (42 tests); `engine/assets/vehicles/README.md`.
- DONE A3.4 car (headless-verified, browser-unverified) — `vehicles/{car,vehicle-def,vehicle-controller,vehicle-system,vehicle-camera,driving}.ts`, `assets/vehicles/car_compact.json`; 48 tests (car 20, system+camera 8, variants 42 incl. car). Quirks: A3 card §quirks, PLAYBOOK_FEEDBACK.
- DONE A3.3 cameras — spring arm, first-person, orbit (agent; e2e logic checked in browser by CDP per agent log).
- DONE A3.2 on-foot controller + input (agent) — card numbers verified headless.
- DONE A3.1 physics world + colliders (agent) — decimated trimesh terrain colliders (Rapier 0.21 heightfield defect).
- DONE A2.4 facades + roofs, A2.3 terrain, A2.2 pack loader + streamer, A2.1 app shell (agent) — deviations in the archive log + PLAYBOOK_FEEDBACK.
- DONE A1 (all of A1.1–A1.15, R1–R5) and A0.1–A0.9 (agent) — on the fixture city only; the real-data path (fetch from the network) has never run live.

## Not started (by design, order enforced by AGENTS.md R18)
A2.5–A2.13, A3.5, A4, A5, A6, A7 (except A7.1/A7.2 validator parts), A8, AS, M2–M5.

## Milestones
- [x] MA0 scout-ready (tools exist; Lindau scout steps not run)   - [ ] MA0.5 world in the browser   - [ ] MA0.7 walk and drive   - [ ] MA0.8 one activity   - [ ] GS fun check
- [ ] MA1 pilot-ready   - [ ] MP portability proven   - [ ] MA2 Ruhrside parity

## City checklist (lindau)
- [~] B0 intake: city.yaml + sources + frame proposal done offline; resolve/districts/box/fetch/frame-freeze pending (networked)
- [~] G0: decisions given by the human, frame not frozen
- [ ] B1 research (dossier, memory interview postponed by the human)   - [ ] B2 … B10
