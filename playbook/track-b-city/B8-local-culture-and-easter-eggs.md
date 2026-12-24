# B8 — Local culture and easter eggs (city-wide)

Goal: the things locals recognise and visitors miss, turned from verified facts into playful content.

### B8.1 Deep research  🟡
Do: aim for ≥ 60 verified facts for city v1 in `content/facts.json`. Categories: food and drink, festivals and events, dialect and sayings, sports clubs, transport quirks, local legends and oddities, architecture details, nature and weather, friendly rivalries, local products, place nicknames. Grade sources as in B1.4; a claim found only in forums or blogs is never a fact. Record conflicting sources and set `verified: false`. Set `sensitivity` honestly. Sources come from the research tools and public APIs; web search is optional.

### B8.2 Culture map  🟡
Do: `research/culture-map.md`, one row per verified fact with its use: collectible, quiz question, chatter line, business pun, activity theme, mission hook, easter egg, loading-screen tip. Use each fact at most twice.

### B8.3 Easter eggs  🟡 (creative)
Do: 15–30 entries for city v1 in `world.json easter_eggs` (`egg_` ids): hidden collectibles, visual gags (a small prop scene), interaction gags (doorbell or NPC lines), secret spots (a rooftop, a courtyard) with a small reward, local legends presented clearly as legend, achievements. Each needs a place (tool or picker), a trigger and fact ids where it touches reality.

### B8.4 Collectible sets  🟡
Do: 2–4 city-wide sets across districts (for example local specialities, bridges, hidden mascots), each with a reward.

### B8.5 Tone and sensitivity review  🟢 (QA reviewer)
Do: check every string in `content/i18n/*.json`: punches up, not down; no real private people; no real businesses or brands; no jokes about tragedies, crimes, war or religion; dialect used affectionately; no group stereotypes; rivalry with neighbouring towns stays gentle; a 10-year-old could play it. Write `qa/content-review-<date>.md` with keys and verdicts; the content designer fixes the flagged lines.
