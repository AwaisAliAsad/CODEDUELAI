# CodeDuel AI — Interview Integrity System

How the AI interviewer monitors an interview fairly, what it can and cannot detect, how risk is scored, and how a recruiter reviews it.

**Principle:** monitoring produces *signals for human review*. No single signal, and no score, decides that a candidate cheated. The system never disqualifies anyone automatically.

## 1. Architecture

```
Browser (candidate)                                    Server (FastAPI)                         Recruiter
──────────────────                                     ────────────────                         ─────────
useFaceMonitor   ─┐                                    POST /session/{id}/consent               /recruiter
useAudioMonitor  ─┼─ DetectorEvent ─► useProctoring ─► POST /session/{id}/events  ─► catalog ─► list: risk band, live, review status
useBrowserMonitor┘   (pure rules in                    POST /session/{id}/heartbeat   (caps,     /recruiter/[id]
ContentGuard     ─┘   lib/proctor/detectors.ts)        POST /session/{id}/liveness    dedupe,    live status, risk breakdown,
                                                                                      deduction) timeline + evidence, dismiss,
                      Nova speaks a neutral notice                                   │          investigate, notes, export
                                                                                     ▼
                                                                       IntegrityEvent (evidence encrypted)
                                                                       scoring.compute_risk (config JSON)
```

| Part | File |
|---|---|
| Event catalog (types, severity, confidence caps, deductions, dedupe windows) | `backend/app/services/integrity/catalog.py` |
| Risk engine (pure function) | `backend/app/services/integrity/scoring.py` |
| Risk engine settings | `backend/app/data/integrity_config.json` |
| Event service (record, merge, review, export, retention) | `backend/app/services/integrity/service.py` |
| Answer verification questions | `backend/app/services/integrity/answer_check.py`, `services/interviewer.py` |
| Candidate endpoints | `backend/app/routes/interview.py` |
| Recruiter endpoints | `backend/app/routes/recruiter.py` |
| Encryption | `backend/app/core/crypto.py` |
| Detection rules (pure, unit tested) | `frontend/src/lib/proctor/detectors.ts`, `signals.ts` |
| Monitors | `frontend/src/hooks/useFaceMonitor.ts`, `useAudioMonitor.ts`, `useBrowserMonitor.ts`, `useProctoring.ts` |
| Consent screen | `frontend/src/components/interview/ConsentCard.tsx` |
| Recruiter dashboard | `frontend/src/app/recruiter/` |

The browser only *reports*. The server owns every decision that matters: it rejects unknown event types, caps the confidence the browser claims, merges repeats, decides severity and deductions, and computes the risk score. A modified browser can lie about events, but cannot raise its own confidence or invent new kinds of evidence.

## 2. What is monitored

### Camera (Face-API.js, in the browser, every 0.5 s)

| Signal | Rule | Event |
|---|---|---|
| Face presence | No face for 5 s | `FACE_MISSING` (Nova asks the candidate to come back, no marks) |
| Multiple faces | A second face for 2 s, at most once per 15 s | `MULTIPLE_FACES` (confidence = detector score of the second face) |
| Head pose and gaze | Head turned, or pupils shifted from the candidate's own baseline, for 3 s | `LOOKING_AWAY` |
| Repeated glances | 5 glances away within 30 s | `FREQUENT_GLANCES` |
| Identity change | Face descriptor compared with a reference from the start; 3 mismatches in a row (distance > 0.55) | `IDENTITY_MISMATCH` |
| Still image or frozen video | No blink and under 0.6 px motion for 60 s | `STATIC_VIDEO_SUSPECTED` |
| Optional liveness | Lobby challenge: turn each way and blink within 20 s | `LIVENESS_FAILED` if not completed |

The face reference descriptor stays in the browser (`sessionStorage`, cleared when the interview ends). It is never uploaded.

### Microphone (Web Audio, in the browser, every 0.1 s)

Voice activity (loudness above an adaptive noise floor) and pitch are compared with the camera:

* Speech while the candidate's lips are moving → the candidate. Their pitch becomes a baseline.
* Speech for 1.5 s while the lips are still → `BACKGROUND_SPEECH` (confidence 0.55).
* Same, with pitch more than 35% away from the candidate's baseline → `SECOND_VOICE` (confidence 0.7).
* Nova's own voice and 1 s of echo after it are ignored. Nothing is decided when the face is not visible.

**Fairness:** words, accent, speech rate and speaking style are never analysed. Audio events never deduct marks; they only feed the risk score for review.

### Browser

| Signal | Event |
|---|---|
| Tab hidden (`visibilitychange`) | `TAB_SWITCH` with duration. Nova asks the candidate to return; after a 3 s grace period marks are deducted |
| Window lost focus without hiding (`blur`) | `WINDOW_FOCUS_LOST` (lower confidence: system popups cause this too) |
| Left full screen | `FULLSCREEN_EXIT` (banner to return; no marks) |
| Same interview open in two tabs (`BroadcastChannel`) | `DUPLICATE_SESSION` |
| Copy, paste (with size), screenshot keys, developer tools keys | `COPY_ATTEMPT`, `PASTE_ATTEMPT`, `SCREENSHOT_ATTEMPT`, `DEVTOOLS_ATTEMPT` |
| More than 60 characters at once, or over 25 characters per second, in the answer box | `UNUSUAL_TYPING` (weak; logged silently) |

Only counts and timings are used for typing. Keys are never recorded.

### Answers

When a first answer is very strong (quality ≥ 80, no missed concepts), Nova asks one short verification question about a concept the candidate covered, from the same knowledge base. If the explanation is much weaker (score < 30, or skipped), `ANSWER_INCONSISTENCY` is recorded with confidence ≤ 0.6. Fluent or polished answers are never flagged by themselves; only the gap between the answer and the explanation is a signal.

### Technical issues

`CAMERA_UNAVAILABLE`, `MICROPHONE_UNAVAILABLE` and `MONITORING_ERROR` are severity INFO. They never deduct marks and never add to the risk score. The report labels them "Technical issue".

## 3. What a browser cannot do (honest limits)

* It cannot see other applications, other tabs, or what is on the screen. It cannot detect every external AI tool, a phone off camera, or a second device.
* It cannot block an operating system screenshot tool. The site blocks the keys it sees, clears the clipboard, hides the page for a moment and logs the attempt.
* It cannot reliably tell synthetic or prerecorded audio from a real voice. Speech without matching lip movement is the signal used instead.
* Webcam gaze tracking is approximate (lighting, glasses, camera position). That is why looking away has low confidence, free warnings, and needs several seconds.
* Face recognition can fail with poor light or a large change in pose; identity needs 3 consecutive mismatches and is reviewed by a person.
* There is no coding editor in this app, so code editor signals (keystroke dynamics in code, code paste) do not apply.

Not implemented on purpose: hidden keylogging, screen recording, recording video or audio, any operating system level monitoring.

## 4. Event model

Every event, from any source, is stored in one table (`integrity_events`):

| Field | Meaning |
|---|---|
| `event_id` | UUID |
| `candidate_id`, `interview_id` | Owner and interview |
| `event_type`, `category` | From the catalog: visual, audio, browser, identity, answer, technical |
| `timestamp`, `last_seen` | First and latest occurrence |
| `duration_ms`, `occurrences` | How long, and how many repeats were merged into it |
| `severity` | INFO, LOW, MEDIUM, HIGH (can rise: a 30 s absence or a 200 character paste becomes HIGH) |
| `confidence` | 0 to 1, capped per type by the server |
| `description` | Plain explanation shown to the recruiter |
| `evidence_ref`, `evidence` | Small scalar facts (distance, pitch, characters, glances). Encrypted at rest |
| `penalty` | Marks deducted, decided by the server |
| `review_status`, `review_note`, `reviewed_by`, `reviewed_at` | Recruiter review (note encrypted) |

### Catalog

| Type | Category | Severity | Max confidence | Marks | Dedupe (s) |
|---|---|---|---|---|---|
| `TAB_SWITCH` | browser | MEDIUM | 0.95 | 5 after 3 s | 0 |
| `WINDOW_FOCUS_LOST` | browser | LOW | 0.7 | 5 after 3 s | 0 |
| `FULLSCREEN_EXIT` | browser | LOW | 0.9 | 0 | 20 |
| `DUPLICATE_SESSION` | browser | MEDIUM | 0.9 | 0 | 60 |
| `COPY_ATTEMPT` | browser | LOW | 0.9 | 2 | 5 |
| `PASTE_ATTEMPT` | browser | MEDIUM | 0.95 | 3 | 5 |
| `SCREENSHOT_ATTEMPT` | browser | MEDIUM | 0.8 | 5 | 5 |
| `DEVTOOLS_ATTEMPT` | browser | LOW | 0.8 | 2 | 5 |
| `UNUSUAL_TYPING` | browser | LOW | 0.5 | 0 | 30 |
| `FACE_MISSING` | visual | MEDIUM | 0.85 | 0 | 10 |
| `MULTIPLE_FACES` | visual | HIGH | 0.85 | 5 | 15 |
| `LOOKING_AWAY` | visual | LOW | 0.6 | 2 after 2 free warnings | 15 |
| `FREQUENT_GLANCES` | visual | LOW | 0.55 | 2 after 2 free warnings | 30 |
| `IDENTITY_MISMATCH` | identity | HIGH | 0.8 | 0 | 60 |
| `STATIC_VIDEO_SUSPECTED` | identity | MEDIUM | 0.6 | 0 | 120 |
| `LIVENESS_FAILED` | identity | LOW | 0.5 | 0 | 60 |
| `BACKGROUND_SPEECH` | audio | MEDIUM | 0.65 | 0 | 20 |
| `SECOND_VOICE` | audio | HIGH | 0.75 | 0 | 20 |
| `ANSWER_INCONSISTENCY` | answer | MEDIUM | 0.6 | 0 | 0 |
| `CAMERA_UNAVAILABLE`, `MICROPHONE_UNAVAILABLE`, `MONITORING_ERROR` | technical | INFO | 1.0 | 0 | 30 |

Marks are deducted only for events a candidate clearly controls (leaving the tab, another person, copy, paste, screenshots, repeated looking away), only when confidence is at least 0.5, never for merged repeats, and the total is capped at **30**. Signals that can have innocent causes (audio, identity, liveness, answers) cost no marks; they raise the risk score for a person to look at.

## 5. Risk score (0 to 100)

`scoring.compute_risk` is a pure function configured by `integrity_config.json`:

1. Skip dismissed events and anything worth 0 severity points (INFO, technical).
2. Merge events of the same type inside its dedupe window.
3. Points per event = severity points (LOW 4, MEDIUM 10, HIGH 20) × confidence × category weight (identity 1.1, visual 1.0, audio 0.9, browser 0.8, answer 0.6) × duration factor (up to 1.5 at 30 s) × 0.7^n for the n‑th repeat of the same type.
4. Cap each category at 45, so one noisy source cannot dominate.
5. Correlation: if 2 categories each have at least 3 points, × 1.15; 3 or more, × 1.3. Independent sources agreeing is stronger evidence.
6. Weak signal rules: a single signal below 0.8 confidence is capped at 24 (Low); if every signal is below 0.6, the score is capped at 49 (Moderate).

| Band | Score |
|---|---|
| Low | 0 to 24 |
| Moderate | 25 to 49 |
| High | 50 to 74 |
| Critical | 75 to 100 |

The engine also returns `evidence_confidence` (how sure the signals are, separate from how many there are), points per category, and which cap applied, so a recruiter can see *why* a score is what it is. The weights are starting values: calibrate them on real interviews before relying on the bands.

## 6. Recruiter review

Users with role `recruiter` or `admin` see **Integrity review** in the side menu. Make one with:

```bash
cd backend && python -m app.scripts.make_recruiter someone@example.com
```

* **List** (`/recruiter`): every consented interview with live status, risk band and score, open events, review status. Filter by band and review status. Refreshes every 5 s.
* **Detail** (`/recruiter/[id]`): live module status (every 3 s while the interview runs), risk breakdown, consent record, scores, and the timeline with evidence.
* **Actions**: dismiss an event as a false positive (reason required; removes its marks and its risk), mark for investigation, reopen, write notes, set the final status (needs review, cleared, flagged), export JSON or CSV.

## 7. Consent, accessibility and privacy

* Nothing starts before consent. The lobby explains what is monitored, what is stored and why, the retention period, and the browser monitoring. The candidate ticks camera, microphone and browser monitoring separately. `/start`, `/events` and `/heartbeat` refuse an interview without consent.
* **Accessible option**: for an accessibility need or a device without camera or microphone. Camera and microphone are never started, behaviour is not scored, answers are scaled to 100, and a recruiter reviews. The reason is stored encrypted.
* The candidate sees a live status strip of every active monitor during the interview: nothing is hidden.
* No raw video, audio or images are stored or uploaded. Only events, small scalar evidence and behaviour percentages.
* Evidence, review notes and the accommodation reason are encrypted with Fernet (`INTEGRITY_KEY`, or derived from `SECRET_KEY`). Evidence is only returned by recruiter endpoints.
* Candidates can only send events for their own interview (others get 404). Recruiter endpoints need the recruiter role (others get 403).
* **Retention**: `INTEGRITY_RETENTION_DAYS` (default 180). On startup, events and live status of interviews that ended before that are deleted.
* Voice answers use the browser's speech recognition (in Chrome this is processed by Google). Candidates can type instead.

## 8. Tests

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest tests -q   # 31 tests
cd frontend && npm test                                                          # 16 tests
```

* `backend/tests/test_scoring.py`: bands, weak signal caps, dismissed and technical events, dedupe, decay, category cap, correlation, duration, deduction and severity rules, catalog completeness, answer check never flags fluent answers.
* `backend/tests/test_integrity_api.py`: consent rules, confidence caps, merge, technical issues, unknown types, evidence filtering and encryption, ownership, heartbeat, liveness, recruiter role, risk and evidence, dismiss with reason returns marks, final review, JSON and CSV export, retention purge.
* `frontend/tests/proctor.test.ts`: signal maths, face missing, multiple faces (persistence and cooldown), looking away, glances, identity, frozen video, liveness challenge, audio (own voice, Nova's voice, background speech, second voice, face not visible), typing.
