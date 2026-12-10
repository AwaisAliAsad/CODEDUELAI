"""
CodeDuel AI interview rubric (documented in docs/RUBRIC.md).

Total = 100 points, split into two halves (50 / 50 by default; the candidate can move it between 10 / 90 and 90 / 10 before the interview):

  Behaviour (facial activity)  50 points   <- default share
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

from typing import Dict, List, Optional, Tuple

from app.services.integrity.catalog import public_catalog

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

# Before the interview starts the candidate can move points between behaviour and answers.
# Both halves always keep at least 10 points, so neither part of the interview is ignored.
MIN_BEHAVIOUR_WEIGHT = 10
MAX_BEHAVIOUR_WEIGHT = 90


def split_for(behaviour_weight: Optional[int]) -> Tuple[int, int]:
    """(behaviour points, answer points) out of 100 for a session; the default is 50 / 50."""
    b = BEHAVIOUR_WEIGHT if behaviour_weight is None else int(behaviour_weight)
    b = max(MIN_BEHAVIOUR_WEIGHT, min(MAX_BEHAVIOUR_WEIGHT, b))
    return b, 100 - b


def level_for(score: float) -> int:
    """Index (0 to 3) of the BARS level a 0 to 100 score falls in."""
    index = 0
    for i, level in enumerate(LEVELS):
        if score >= level["min"]:
            index = i
    return index


def score_criteria(raw: Dict[str, float], behaviour_weight: Optional[int] = None) -> List[Dict]:
    """Turn raw 0 to 100 criterion scores into weighted, explained results.

    behaviour_weight moves points between the two halves; each criterion keeps its share of its half.
    """
    b, a = split_for(behaviour_weight)
    scale = {"behaviour": b / BEHAVIOUR_WEIGHT, "answer": a / ANSWER_WEIGHT}
    results = []
    for c in RUBRIC:
        score = round(raw.get(c["key"], 0.0), 1)
        lvl = level_for(score)
        weight = round(c["weight"] * scale[c["group"]], 1)
        results.append({
            "key": c["key"],
            "group": c["group"],
            "label": c["label"],
            "weight": weight,
            "score": score,
            "points": round(score * weight / 100, 1),
            "level": LEVELS[lvl]["name"],
            "level_index": lvl,
            "descriptor": c["levels"][lvl],
        })
    return results


def public_rubric() -> Dict:
    return {
        "levels": LEVELS,
        "behaviour_weight": BEHAVIOUR_WEIGHT,
        "answer_weight": ANSWER_WEIGHT,
        "min_behaviour_weight": MIN_BEHAVIOUR_WEIGHT,
        "max_behaviour_weight": MAX_BEHAVIOUR_WEIGHT,
        "criteria": RUBRIC,
        "integrity": public_catalog(),
    }
