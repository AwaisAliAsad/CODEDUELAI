# CodeDuel AI — Interview Scoring Rubric

Code: `backend/app/services/rubric.py` (single source of truth). The report page shows the same rubric.

## 1. Weights (100 points)

| Group | Criterion | Weight | What is measured | SRS link |
|---|---|---|---|---|
| **Behaviour (facial activity) — 50** | Face presence | 20 | % of camera samples with a face in frame (Face-API.js, 1 sample/second) | Module 4 FE-5 |
| | Eye contact | 15 | % of samples where head pose faces the screen (yaw from 68 facial landmarks) | Module 4 FE-5 |
| | Composure & engagement | 15 | % of samples with a calm/positive expression (neutral or happy) | Module 4 FE-5 |
| **Answer quality — 50** | Concept coverage | 20 | Share of the question's key concepts covered (keyword/alias match + semantic match) | BO-3: conceptual understanding |
| | Technical accuracy | 15 | RAG similarity between the answer and the curated reference answer (ChromaDB) | BO-3: explanation quality |
| | Communication clarity | 15 | Length (40), structure and reasoning words (30), fluency / few fillers (30) | BO-3: communication clarity |

**Why these weights**
- Behaviour = 50% is the evaluation committee's requirement (at least 50%).
- Inside behaviour, **presence** is highest because eye contact and composure can only be measured when the face is visible. Expression reading is less precise, so composure gets less weight.
- Inside answers, **concept coverage** is highest because a technical interview mainly tests conceptual understanding. Accuracy and clarity share the rest equally.

## 2. Four level scale (BARS)

Every criterion is scored 0 to 100, then placed on a behaviourally anchored rating scale. Each level has a written descriptor (see `rubric.py`), so every score can be explained.

| Level | Score range |
|---|---|
| Beginner | 0 – 24 |
| Developing | 25 – 49 |
| Competent | 50 – 74 |
| Strong | 75 – 100 |

Points for a criterion = `score × weight / 100`. Total = sum of all six.

## 3. Rules that make the score fair

- **Follow ups never lower a score.** The main answer and its follow ups are merged per question: concepts = union of all attempts, accuracy = best attempt, clarity = average.
- **Unanswered or skipped questions count as 0** for the answer criteria (the average is over all planned questions).
- **Off topic answers** (accuracy below 20) are capped at 30 for clarity.
- **Camera off** (fewer than 5 samples) → all behaviour criteria score 0 and the report shows a warning.

## 4. Integrity deductions (anti cheating)

Integrity is not part of the 100 point rubric. Deductions are taken from the rubric total, so the final score is `rubric total − integrity deduction` (never below 0). The browser reports events; the **server** decides severity, confidence and deduction (`services/integrity/catalog.py`). The full system, including the separate 0 to 100 risk score for recruiters, is in [`INTEGRITY.md`](INTEGRITY.md).

| Event | Deduction | Why |
|---|---|---|
| Left the interview tab or window for more than 3 seconds | 5 | Nova asks the candidate to return at once. 3 seconds is the grace period for accidental clicks. |
| Left and came back within 3 seconds | 0 (warning only) | Logged so the report is transparent, but not punished. |
| Another person in the camera for over 2 seconds | 5 (repeats within 15 s merged) | Someone else could be helping. |
| Looking away for 3 seconds, or 5 glances in 30 seconds | Warning the first 2 times, then 2 | Webcam gaze tracking is approximate, so a single glance never costs marks. |
| Screenshot or print key | 5 | Questions must not be captured and shared. |
| Paste into the answer box | 3 | Answers must be the candidate's own words. |
| Copy attempt | 2 | Copying alone does not change the answer. |
| Developer tools shortcut | 2 | Could be used to read the page source. |
| Background speech, a second voice, identity or liveness signals, answer inconsistency | 0 | Can have innocent causes. They raise the risk score for a recruiter to review. |
| Camera or microphone failure | 0 | A technical issue, never cheating. |

Total deduction is capped at **30 points**. Events with confidence below 0.5 never deduct. Every event appears in the report with its reason, and a recruiter can dismiss a false alarm with a reason, which returns the marks.

**Accessible mode:** a candidate who cannot use a camera or microphone (accessibility need or hardware) chooses this at consent. Behaviour criteria are not assessed and the answer points are scaled to 100, so the candidate is not penalised for it.

How eye direction is measured: for each eye, the darkest pixels inside the eye landmarks (the pupil) give a left to right position. The first 8 samples where the head faces the screen set the candidate's own normal position; a shift of more than 16% of the eye width counts as eyes away. Video never leaves the browser.

## 5. Calibration

Similarity raw cosine is stretched from 0.30 (off topic) to 0.85 (correct answer in own words) onto 0–100. A concept counts as covered by meaning when a 5+ word sentence has cosine ≥ 0.55 with the concept note **and** that concept is the sentence's closest concept. One sentence can earn at most one concept, so a general sentence about the topic cannot tick every concept at once. These values were set from sample answers (correct, partial, off topic) and live in `evaluator.py`.
