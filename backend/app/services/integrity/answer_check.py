"""
Answer integrity analysis.

Idea: someone who really understands an answer can explain it again in their
own words. After a very strong first answer, Nova asks one short verification
question about a concept the candidate covered (retrieved from the RAG
knowledge base). If the explanation is weak, an ANSWER_INCONSISTENCY event is
recorded for a recruiter to look at.

Fairness rules:
  * a polished or fluent answer is never treated as evidence of cheating by itself
  * the event never deducts marks and its confidence is capped (catalog max_conf 0.6)
  * Nova reacts neutrally; the candidate is not accused
"""

from typing import Dict, Optional

import numpy as np

from app.models.question import Question
from app.services import rag

VERIFY_MIN_QUALITY = 80      # only very strong first answers get a verification question
EXPLAIN_FLOOR = 0.25         # cosine similarity that means "unrelated"
EXPLAIN_CEILING = 0.65       # cosine similarity that means "explains the concept well"
WEAK_EXPLANATION = 30        # explanation score below this is inconsistent with a strong first answer


def verification_question(question: Question, covered: list) -> Optional[Dict]:
    """A follow up about a concept the candidate already covered, from the knowledge base."""
    if not covered:
        return None
    hits = rag.retrieve(question.prompt, question.topic, "followup", concepts=covered, k=4)
    hit = next((h for h in hits if h["question_id"] == question.id and h["concept"] in covered), None)
    return hit


def explanation_score(question: Question, concept_name: str, answer: str) -> float:
    """0 to 100: how well the answer explains one concept (aliases, then meaning)."""
    concept = next((c for c in question.concepts if c["name"] == concept_name), None)
    if not concept:
        return 0.0
    text = f" {answer.lower()} "
    if any(f" {p.lower()} " in text for p in [concept["name"], *concept.get("aliases", [])]) and len(answer.split()) >= 8:
        return 100.0
    vecs = rag.embed([answer, f"{concept['name']}: {concept['note']}"])
    cosine = float(np.dot(vecs[0], vecs[1]))
    scaled = (cosine - EXPLAIN_FLOOR) / (EXPLAIN_CEILING - EXPLAIN_FLOOR)
    return round(max(0.0, min(1.0, scaled)) * 100, 1)


def check(first_quality: float, explanation: float, skipped: bool) -> Optional[Dict]:
    """Returns the event details if the explanation does not match the first answer, else None."""
    if first_quality < VERIFY_MIN_QUALITY:
        return None
    if not skipped and explanation >= WEAK_EXPLANATION:
        return None
    gap = first_quality - (0 if skipped else explanation)
    confidence = round(min(0.6, 0.35 + gap / 400), 2)  # bigger gap, a bit more confidence; never above 0.6
    return {
        "confidence": confidence,
        "evidence": {
            "first_answer_quality": round(first_quality, 1),
            "explanation_score": 0.0 if skipped else explanation,
            "skipped_verification": skipped,
        },
    }
