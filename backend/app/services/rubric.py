"""
CodeDuel AI interview rubric (documented in docs/RUBRIC.md).

Total = 100 points, split into two equal halves:

  Behaviour (facial activity)  50 points   <- evaluation committee requirement (at least 50 percent)
      Face presence            20
      Eye contact              15
      Composure & engagement   15

  Answer quality               50 points   <- the three SRS evaluation dimensions
      Concept coverage         20   (conceptual understanding)
      Technical accuracy       15   (explanation quality, RAG similarity to reference answer)
      Communication clarity    15   (communication clarity)

Every criterion is scored 0 to 100 and then placed on a four level
behaviourally anchored rating scale (BARS). Each level has a written
descriptor, so a score can always be explained to the student.
"""

from typing import Dict, List

LEVELS = [
    {"name": "Beginner", "min": 0},
    {"name": "Developing", "min": 25},
    {"name": "Competent", "min": 50},
    {"name": "Strong", "min": 75},
]

RUBRIC: List[Dict] = [
    {
        "key": "face_presence",
        "group": "behaviour",
        "label": "Face presence",
        "weight": 20,
        "measures": "Share of camera samples in which the candidate's face is in frame.",
        "why": "Presence is the base for every other behaviour signal and shows the candidate stayed in the interview. It gets the largest behaviour weight.",
        "levels": [
            "Mostly out of frame or camera off; the interviewer could rarely see the candidate.",
            "Often left the frame or sat too far away.",
            "In frame for most of the interview with a few gaps.",
            "Stayed clearly in frame for almost the whole interview.",
        ],
    },
    {
        "key": "eye_contact",
        "group": "behaviour",
        "label": "Eye contact",
        "weight": 15,
        "measures": "Share of samples where head pose (from 68 facial landmarks) faces the screen.",
        "why": "Looking at the interviewer signals attention and confidence, a standard item in structured interview checklists.",
        "levels": [
            "Rarely faced the screen; mostly looked away or down.",
            "Faced the screen part of the time but looked away often.",
            "Faced the screen most of the time with natural glances away.",
            "Kept steady, natural eye contact throughout.",
        ],
    },
    {
        "key": "engagement",
        "group": "behaviour",
        "label": "Composure & engagement",
        "weight": 15,
        "measures": "Share of samples with a calm or positive expression (neutral or happy) rather than fear, anger or sadness.",
        "why": "Staying composed under questioning is part of interview performance, but expression reading is less precise than presence, so it gets a smaller weight.",
        "levels": [
            "Looked visibly stressed or disengaged for most of the interview.",
            "Composure dropped often, especially on harder questions.",
            "Mostly calm with short moments of stress.",
            "Calm, positive and engaged throughout.",
        ],
    },
    {
        "key": "concept",
        "group": "answer",
        "label": "Concept coverage",
        "weight": 20,
        "measures": "Share of each question's key concepts mentioned or explained, merged across the main answer and follow ups.",
        "why": "Conceptual understanding is the main goal of a technical interview (SRS BO-3), so it gets the largest answer weight.",
        "levels": [
            "Missed most of the key ideas.",
            "Covered a few key ideas but left major gaps.",
            "Covered most key ideas with some gaps.",
            "Covered nearly all key ideas.",
        ],
    },
    {
        "key": "accuracy",
        "group": "answer",
        "label": "Technical accuracy",
        "weight": 15,
        "measures": "Semantic similarity between the answer and the curated reference answer, retrieved from the vector store.",
        "why": "Checks that the explanation as a whole matches the correct answer, not just keywords (explanation quality in the SRS).",
        "levels": [
            "Answer was off topic or incorrect.",
            "Partly related but with notable errors or confusion.",
            "Mostly correct with minor gaps.",
            "Accurate and close to an expert answer.",
        ],
    },
    {
        "key": "clarity",
        "group": "answer",
        "label": "Communication clarity",
        "weight": 15,
        "measures": "Answer length, structure (several sentences, reasoning words like because or for example) and fluency (few filler words).",
        "why": "Interviewers judge how well an idea is explained, not only whether it is known (communication clarity in the SRS).",
        "levels": [
            "Very short, unclear or off topic.",
            "Understandable but thin, with little reasoning.",
            "Clear with some structure and reasoning.",
            "Well structured, reasoned and fluent.",
        ],
    },
]

BEHAVIOUR_WEIGHT = sum(c["weight"] for c in RUBRIC if c["group"] == "behaviour")  # 50
ANSWER_WEIGHT = sum(c["weight"] for c in RUBRIC if c["group"] == "answer")        # 50


def level_for(score: float) -> int:
    """Index (0 to 3) of the BARS level a 0 to 100 score falls in."""
    index = 0
    for i, level in enumerate(LEVELS):
        if score >= level["min"]:
            index = i
    return index


def score_criteria(raw: Dict[str, float]) -> List[Dict]:
    """Turn raw 0 to 100 criterion scores into weighted, explained results."""
    results = []
    for c in RUBRIC:
        score = round(raw.get(c["key"], 0.0), 1)
        lvl = level_for(score)
        results.append({
            "key": c["key"],
            "group": c["group"],
            "label": c["label"],
            "weight": c["weight"],
            "score": score,
            "points": round(score * c["weight"] / 100, 1),
            "level": LEVELS[lvl]["name"],
            "level_index": lvl,
            "descriptor": c["levels"][lvl],
        })
    return results


# ---------------------------------------------------------------- integrity
# Deductions for cheating signals, taken from the final total after the rubric.
# A tab switch is only penalised if the candidate stays away longer than the grace period
# (Nova asks them to come back first). Total deduction is capped so one mistake
# cannot wipe out a whole interview.

TAB_GRACE_SECONDS = 3
INTEGRITY_CAP = 30

# Looking away is first a warning: the first FREE_GAZE_WARNINGS are free, later ones cost points.
# Eye and head tracking from a webcam is not perfect, so one glance must never cost marks.
FREE_GAZE_WARNINGS = 2

INTEGRITY_RULES: Dict[str, Dict] = {
    "multiple_faces": {"label": "Another person in the camera", "penalty": 5,
                       "reason": "More than one face was seen for over 2 seconds. Nobody else may help during the interview."},
    "looking_away": {"label": "Looking away from the screen", "penalty": 2,
                     "reason": "Head or eyes stayed off the screen for 3 seconds, as if reading from somewhere. "
                               f"The first {FREE_GAZE_WARNINGS} times are warnings only."},
    "frequent_glances": {"label": "Repeated glances away", "penalty": 2,
                         "reason": "Looked away 5 or more times within 30 seconds. "
                                   f"The first {FREE_GAZE_WARNINGS} times are warnings only."},
    "tab_switch": {"label": "Left the interview screen", "penalty": 5,
                   "reason": "Switched tab or window for more than 3 seconds. Looking up answers is not allowed."},
    "tab_return": {"label": "Left the screen briefly", "penalty": 0,
                   "reason": "Switched away but came back within 3 seconds. Warning only."},
    "screenshot": {"label": "Screenshot attempt", "penalty": 5,
                   "reason": "Pressed a screenshot or print key. Interview questions must not be captured."},
    "copy": {"label": "Copy attempt", "penalty": 2,
             "reason": "Tried to copy interview content."},
    "paste": {"label": "Paste attempt", "penalty": 3,
              "reason": "Tried to paste text into the answer. Answers must be your own words."},
    "devtools": {"label": "Developer tools shortcut", "penalty": 2,
                 "reason": "Tried to open developer tools or view the page source."},
}


GAZE_KINDS = ("looking_away", "frequent_glances")


def integrity_penalty(kind: str, duration_ms: int = 0, earlier_gaze_events: int = 0) -> float:
    rule = INTEGRITY_RULES.get(kind)
    if not rule:
        return 0.0
    if kind in GAZE_KINDS and earlier_gaze_events < FREE_GAZE_WARNINGS:
        return 0.0
    if kind == "tab_switch" and duration_ms < TAB_GRACE_SECONDS * 1000:
        return 0.0
    return float(rule["penalty"])


def public_rubric() -> Dict:
    return {
        "levels": LEVELS,
        "behaviour_weight": BEHAVIOUR_WEIGHT,
        "answer_weight": ANSWER_WEIGHT,
        "criteria": RUBRIC,
        "integrity": {
            "grace_seconds": TAB_GRACE_SECONDS,
            "free_gaze_warnings": FREE_GAZE_WARNINGS,
            "cap": INTEGRITY_CAP,
            "rules": [{"kind": k, **v} for k, v in INTEGRITY_RULES.items() if v["penalty"]],
        },
    }
