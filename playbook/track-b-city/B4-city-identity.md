# B4 — City identity

Goal: facades, roofs, shops, furniture, signs and sounds that read as *this* town (judged at G3: scorecard I3, I4).
Inputs: `schemas/identity.schema.json` and the facade style catalog `engine/assets/facades/styles.json` (A2.4), `engine/assets/catalog.json` (furniture variants), build meta.

### B4.1 Street-level references  🟢
Do: `python -m citycompiler <c> research refs district:<id> --n 30` → `research/refs/district-<id>/` (ledgered, reference only).

### B4.2 Palette  🟢
Do: `python tools/palette.py <c> --district <id>` → `research/palette-<id>.json` (colour clusters with hex and share, pre-sorted into walls, roofs, trims). Remove clusters that are obviously sky, tarmac or cars.

### B4.3 Identity rules  🟡
Do: write `content/identity.json` (schema `identity`): per district a facade style mix (for example `plaster_old_town` 0.7, `timber_frame` 0.1, `gruenderzeit_stone` 0.2), the palettes from B4.2, roof materials by roof type, ground-floor rules (shopfront where a POI links, door elsewhere), furniture variants (lamp, bench, bin, bollard, bus stop, street sign) chosen from the catalog to match the reference photos. Building function or OSM type may override (churches stone, industry brick, modern offices glass). Then `python -m citycompiler <c> build --area pilot --stage buildings,chunks` (styles and tints are assigned at build time).
Check: validate.

### B4.4 Fictional businesses  🟡 (creative)
Do: `python tools/names.py <c> --area pilot` drafts a name for every shop and café POI from locale patterns. Curate: plausible and local, roughly one in five a gentle pun, no real brands, no real people's names. Write `content/businesses.json`.
Check: validate (rejects names that equal a real OSM name in the city or an entry of the brand list).

### B4.5 Signs and local markers  🟢
Do: in `content/world.json` set `place_sign` (official name, country style; Germany: the yellow place-name sign), `plate` (the city's registration code as a verified fact, plus the format), `transit` (an invented operator name and livery colours, `fictional: true`), `street_sign_style`. Locals notice these first.

### B4.6 Ambience  🟢
Do: `world.json ambience` per district with day and night beds from the engine catalog (harbour, old town, park, road, forest). Church landmarks get `bells: true` (B3.7).

### B4.7 Compare  🟢 👁
Do: add the B4.1 reference asset ids as `ref` to matching street shots in `qa/shots.json`, run `make shots CITY=<c> SET=pilot-street`; the HTML sheet shows render and photo side by side. Adjust palette or style mix at most twice; the human judges at G3.
