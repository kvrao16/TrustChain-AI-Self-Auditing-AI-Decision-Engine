# Testing

## 1. Backend unit + API integration tests (pytest), 30 tests

```bash
cd backend
python -m pytest -q
```
The tests use a temporary SQLite database (see `tests/conftest.py`) and the real trained model.

| Area | Tests |
|---|---|
| ML inference | probability bounds, explained contributions |
| URL analysis | look-alike, shortener, raw IP, http, trusted and unverified domains |
| Evidence | credential request vs. security disclaimer vs. neutral OTP mention; URL dots don't split sentences; email domains aren't links |
| Duplicates | exact and near-duplicate detection; duplicates carry zero weight |
| Missing information | sender, verification and link destination checks |
| Abstention | no independent evidence → INSUFFICIENT_EVIDENCE; model alone cannot REJECT |
| Confidence | five components bounded; confidence + uncertainty = 1; learned reliability changes weights |
| Input validation | empty, whitespace-only, missing, over-length, invalid enum, unknown decision (404) |
| Scenarios | A → REJECT, B → ESCALATE/insufficient, C → ESCALATE/human review with high conflicts, D → APPROVE |
| Audit | record creation, JSON trace export, audit events, hash-chain verification |
| Sensitivity Lab | simulation doesn't modify the record; model re-scored; add evidence; invalid input rejected; P4 gate change reported |
| Replay | scenarios A–C reproduce exactly with matching model artifact |
| Outcome feedback | metrics and Beta posterior update; wrong approval gets error attribution; invalid label rejected |
| Metrics | confusion matrix sums to verified outcomes; precision matches the formula |
| Conflicts / evidence | resolution requires notes; human rejection of evidence; DNA links back to input |
| Trust boundary / review | listing with reasons; human decision recorded |
| Graph / dashboard / model | graph edges reference existing nodes; stats and model info |
| Policy | invalid value rejected; new version created; chain stays valid |

| Clean path / summary | casual message auto-approved via clean path; unverifiable bank claim abstains; plain-language summary + latency in trace; demo loader; system evaluation exposed |

**Last run: 35 passed.**

## 2. End-to-end browser test (Playwright), 21 checks

Drives the real UI in Chrome against the real backend and saves `docs/screenshots/*.png`.

```bash
# terminal 1: cd backend && python -m uvicorn app.main:app --port 8000
# terminal 2: cd frontend && npm run dev
cd frontend && npm run e2e
```

Checks: dashboard loads · empty input blocked · scenarios A/B/C/D produce the expected decisions ·
model probability shown separately from confidence · Evidence DNA detail · graph renders ≥ 6 nodes/edges ·
conflict resolved with notes · Sensitivity Lab: decision *holds* when the link, credential and sender evidence are
removed, then *changes* to ESCALATE when threat evidence is also removed, and the stored record stays REJECT ·
replay reproduces exactly · verified outcome recorded with error attribution · trust boundary reasons ·
plain-language summary shown · health page shows live, offline and system-level metrics · Start-here guide renders · audit chain verifies · 3D core renders · **no uncaught browser errors**.

**Last run: 21/21 passed.**

## 3. Defects found by testing and fixed

| Found by | Defect | Fix |
|---|---|---|
| Smoke test | A dot inside a URL split sentences, so credential-request spans started mid-URL | Sentence regex now requires whitespace after `. ! ?` |
| pytest | Three *urgency* phrases counted as "≥ 2 independent risk items", so the case was still auto-REJECTed | P4 counts **distinct categories** |
| Screenshot review | Long evidence spans stretched grid columns (CSS `min-width:auto`) | `min-w-0` on panels and Lab columns |
| Screenshot review | Lab reported "no policy change" when the P4 gate flipped from REJECT to ESCALATE | Policy changes compare each check's outcome, not just whether it triggered |
| E2E | Test matched the "Resolved" tab instead of the "Resolve" button | Exact role-name matching |

## 4. Not covered (limitations)

- No load or performance testing; single-user local use only.
- The WebGL fallback (2D SVG) is implemented but was not exercised in an environment without WebGL.
- Cross-browser testing was done in Chrome only.
