# MODEL CALIBRATION

Which cards your local models handle alone. Filled in during the vertical slice (AS.4) and whenever a 🔴 card is done later. Route work by this evidence, not by guesses.

| Task | Model (name, size, quantisation) | Harness | Attempts | Passed its checks alone? | Escalation used (bigger model / split / human / hosted) | Human minutes | Notes |
|---|---|---|---|---|---|---|---|
| A0.1–A3.3 (≈25 cards) | GLM 5.3 Flash (per the human; size/quantisation/harness unknown) | unknown (task driver `tools/drive.py` exists; unclear whether it was used) | not recorded | its own checks passed; a clean-state run did not (see PLAYBOOK_FEEDBACK R-01…R-08) | unknown | unknown | The 🔴 cards A1.5, A1.7, A2.2, A2.4 and A3.1 were completed. Weaknesses seen: verification quality (vacuous tests, non-hermetic suite, stubs behind done cards), order discipline. Strengths: documented deviations, regression tests for bugs it found. **Fill in attempts per card from the harness logs if they exist.** |
| A3.4 car, A3.6 variants | Claude (review session, frontier model) | chat + shell tools | several tuning iterations | n/a | n/a | 0 | **Not valid evidence for local-model routing.** Needed ~6 measurement-driven iterations (friction, brake units, parking lock, test measurement bugs). If GLM 5.3 Flash is re-run on A3.4 from the card, compare against this. |

## Summary (update after GS)
- Handled alone:
- Needed splitting into sub-cards:
- Needed pairing with the human:
- Routing for the rest of Track A:
