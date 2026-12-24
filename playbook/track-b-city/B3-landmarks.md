# B3 — Landmarks

Goal: the pilot's important places are recognisable; Tier A models approved at G2.
Inputs: `research/landmarks-longlist.json`, build meta, `track-a-engine/A8-landmark-kit.md`, `engine/src/landmarks/README.md`.

### B3.1 Rank  🟢
Do: `python -m citycompiler <c> research landmarks --area pilot --write` merges the candidates into `content/landmarks.json` with signals and:
`importance = 30·tourism_listed + 25·min(1, sitelinks/20) + 15·visual + 10·has_footprint + 10·min(1, photos/10) + 10·gameplay_hook` (+10 if in `memories.json`, capped at 100).
Fill the two signals the tool can't: `tourism_listed` (true if the place appears in a Wikivoyage "See" section or the official tourism list in `research/sources/`); `visual` by type: towers, churches, castles, gates, lighthouses, bridges, statues = 1; distinctive public buildings = 0.5; others = 0. Recompute importance with the tool (`--write` again).
Check: validate.

### B3.2 Tiers  🟢
Do: Tier A = top 5–10 (about one per 0.15 km², at most 10); Tier B = the next 10–15; Tier C = the rest that have a footprint. `model.strategy`: A `kit_replace`, B `lod2_plus_kit`, C `lod2_only`. All `status: candidate`. Statues, fountains and small monuments without a footprint become Tier B with a `statue` part (`replaces.mode: none`).

### B3.3 References and dimensions  🟢
Do: for Tier A and B, `python -m citycompiler <c> research refs <lm> --n 20` (Tier B: `--n 8`) and `research dims <lm>`; write `references` (ledger asset ids) and `measured` into each entry.
Check: every Tier A entry has ≥ 5 references and `measured`.

### B3.4 Landmark cards (Tier A)  🟡 👁
Do: copy `playbook/templates/landmark-card.md` to `research/landmark-cards/<lm>.md`. Fill in: why it matters (fact ids), measured dimensions, signature features in recognisability order, colours from `python tools/palette.py --images research/refs/<lm>/ --k 5`, the parts plan. Without vision: write the features from the Wikipedia and Commons descriptions and tick "needs human feature check"; the human confirms them in the G2 packet.

### B3.5 Specs and build  🟡
Do: write `content/landmarks/<lm>.spec.json` (copy the shape of `playbook/examples/_fixture/content/landmarks/lm_fixture_tower.spec.json`; follow the recognisability order in A8). Tier B specs add 1–5 parts to the LoD2 mesh (`replaces.mode: augment`). Tier C needs no spec, only `tint` in the entry. Then run `python tools/validate.py <c>` (checks dimension tolerance), `python -m citycompiler <c> build --area pilot --stage buildings,chunks`, `make shots CITY=<c> SET=landmarks`.

### B3.6 Self-review loop  🟡 👁
Do: for each Tier A landmark judge the **gameplay-camera views first** (eye height on the approach routes, the chase camera, the boat view for waterfront landmarks), the 45° views second. Answer yes or no: silhouette reads right from the approach routes? roof shape and colour? wall colour and material? window or arcade rhythm? signature details visible from where players stand? scale right against neighbours? Fix only the first "no", rebuild, re-shoot. At most 3 rounds, then `status: modelled` with the remaining "no" items in `notes`. With a local vision model, ask it exactly these yes/no questions; without one, put the sheets in the G2 packet.

### B3.7 Discovery content  🟢
Do: for every landmark set `discovery.radius_m` (A 40, B 30, C 20) and `discovery.blurb_key` with a blurb of at most 160 characters per locale that paraphrases verified facts (`discovery.facts`). Churches with bells: `bells: true` in the spec.

### B3.8 Gate G2  🟢
Packet: ranked table (`jq -r '.landmarks[] | [.id,.name,.tier,.importance,.status] | @tsv' content/landmarks.json`), all Tier A sheets beside their references, the feature checks to confirm, and the **blind test sheet** (`make shots CITY=<c> SET=landmarks-blind`: one unlabelled gameplay-camera view per Tier A and B landmark, shuffled and numbered; the answer key stays in `qa/landmarks/blind-key.json`, outside the packet). The human approves the tiers and each Tier A model. A Tier A model is approved only if it was recognised on the blind sheet, ideally by a local, otherwise by the human. Rejected models get at most 2 more rounds. Write `WAITING FOR GATE G2`.
Gate-independent while waiting: B4, B5.1–B5.2.
After G2: `status: approved` for approved models; DECISIONS.md entry.
