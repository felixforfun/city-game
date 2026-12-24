# DECISIONS

One entry per decision, newest first. Gate decisions use the title `G<n> <city> <date>`.

## 2026-12-24 Engine scaffold dependencies
- decided: pin exact versions in `engine/package.json`: vite 8.4.6, typescript 7.1.2, three 0.188.0, @types/three 0.188.0, @dimforge/rapier3d-compat 0.21.0, lil-gui 0.21.0, vitest 5.1.2, @playwright/test 1.66.1, eslint 10.17.0.
- why: A0.2 scaffold; exact pins keep installs reproducible via `engine/package-lock.json`.
- by: agent (A0.2)
- affects: engine/package.json, engine/package-lock.json

## 2026-12-24 Code licence: MIT
- decided: use the MIT licence for this repository.
- why: permissive open-source licence suggested by playbook task A0.1; chosen by the human.
- by: human
- affects: LICENSE
