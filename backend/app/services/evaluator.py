"""
Answer evaluator. Turns one student answer into three 0 to 100 signals:

  concept_score        share of the question's key concepts the answer covers
  similarity_score     how close the answer is to the reference answer (RAG)
  communication_score  how clearly the answer is explained

These three feed the "Answer quality" half of the rubric (see rubric.py).
"""

import re
from typing import Optional, Dict, List

from app.models.question import Question
from app.services import rag

# Calibrated on sample answers: off topic answers score below 0.30 raw cosine,
# a correct answer in the student's own words lands around 0.75 to 0.90.
# We stretch that useful range onto 0 to 100.
SIMILARITY_FLOOR = 0.30
SIMILARITY_CEILING = 0.85

# A concept counts as covered "by meaning" when one answer sentence (5+ words)
# is at least this close to the concept's knowledge note.
CONCEPT_MATCH_THRESHOLD = 0.55

REASONING_WORDS = [
    "because", "therefore", "so that", "which means", "for example", "for instance",
    "such as", "e.g", "whereas", "however", "while", "first", "then", "finally", "in contrast",
]
FILLER_WORDS = ["um", "uh", "umm", "hmm", "like", "you know", "basically", "actually", "kind of", "sort of"]


def _normalise(text: str) -> str:
    return re.sub(r"[^a-z0-9+/ ]", " ", text.lower().replace("-", " "))


def _sentences(text: str, min_words: int = 3) -> List[str]:
    return [s.strip() for s in re.split(r"[.!?;\n]+", text) if len(s.strip().split()) >= min_words]


WINDOW_WORDS = 12  # spoken answers arrive as one long unpunctuated line, so long sentences are read in pieces
WINDOW_STEP = 6


def _chunks(text: str) -> List[str]:
    """Sentences, with long ones split into overlapping windows so each idea is judged on its own."""
    out = []
    for sentence in _sentences(text, min_words=5):
        words = sentence.split()
        if len(words) <= WINDOW_WORDS + WINDOW_STEP:
            out.append(sentence)
        else:
            out += [" ".join(words[i:i + WINDOW_WORDS]) for i in range(0, len(words) - WINDOW_STEP, WINDOW_STEP)]
    return out


def concept_coverage(question: Question, answer: str, judged: Optional[List[str]] = None) -> Dict:
    """
    Check each key concept: by keyword/alias, by meaning, and (when the AI interviewer is on)
    by its judgement, which only counts with a quote that is really in the answer.
    """
    text = f" {_normalise(answer)} "
    asked = f" {_normalise(question.prompt)} "
    have_judge = judged is not None
    judged = set(judged or [])
    covered, missing = [], []
    for concept in question.concepts:
        # Words already in the question do not count: repeating "O(1)" back does not explain it
        phrases = [p for p in [concept["name"], *concept.get("aliases", [])] if f" {_normalise(p).strip()} " not in asked]
        if concept["name"] in judged or any(f" {_normalise(p).strip()} " in text for p in phrases):
            covered.append(concept["name"])
        else:
            missing.append(concept)

    # Semantic pass: catches answers that explain an idea in their own words.
    # Each sentence (or piece of a long one) can earn at most ONE concept: the concept it is closest to.
    # (Without this, one general sentence on the topic would match every concept.)
    sentences = _chunks(answer)
    # Skipped when the judge ran: it reads the whole meaning, and a loose sentence match would
    # credit wrong answers that merely sound like the topic
    if missing and sentences and not have_judge:
        sentence_vecs = rag.embed(sentences)
        concept_vecs = rag.embed([f"{c['name']}: {c['note']}" for c in question.concepts])
        sims = sentence_vecs @ concept_vecs.T  # sentences x all concepts
        missing_names = {c["name"] for c in missing}
        for row in sims:
            best = int(row.argmax())
            name = question.concepts[best]["name"]
            if row[best] >= CONCEPT_MATCH_THRESHOLD and name in missing_names:
                covered.append(name)
                missing_names.discard(name)
        missing = [c for c in missing if c["name"] in missing_names]

    total = len(question.concepts) or 1
    return {
        "concept_score": round(len(covered) / total * 100, 1),
        "covered": covered,
        "missing": [c["name"] for c in missing],
    }


def similarity_score(question: Question, answer: str) -> float:
    raw = rag.answer_similarity(question.id, answer)
    scaled = (raw - SIMILARITY_FLOOR) / (SIMILARITY_CEILING - SIMILARITY_FLOOR)
    return round(max(0.0, min(1.0, scaled)) * 100, 1)


def communication_score(answer: str, similarity: float) -> float:
    """Clarity of explanation, 0 to 100.

    40 points  length: enough words to explain, not rambling
    30 points  structure: several sentences and reasoning words (because, for example)
    30 points  fluency: few filler words (um, like, basically)
    An off topic answer is capped at 30, since clear talk about the wrong thing is not clear communication.
    """
    words = answer.split()
    n = len(words)
    if n == 0:
        return 0.0

    if n <= 25:
        length = 40 * n / 25
    elif n <= 180:
        length = 40
    else:
        length = 30

    text = f" {answer.lower()} "
    sentence_points = 15 if len(_sentences(answer)) >= 2 else 7
    reasoning_hits = sum(1 for w in REASONING_WORDS if f" {w}" in text)
    structure = sentence_points + min(15, reasoning_hits * 5)

    fillers = sum(text.count(f" {f} ") for f in FILLER_WORDS)
    fluency = max(0.0, 30 - (fillers / n) * 300)

    score = length + structure + fluency
    if similarity < 20:
        score = min(score, 30)
    return round(min(100.0, score), 1)


def evaluate(question: Question, answer: str, judged: Optional[List[str]] = None) -> Dict:
    coverage = concept_coverage(question, answer, judged)
    similarity = similarity_score(question, answer)
    return {
        "concept_score": coverage["concept_score"],
        "similarity_score": similarity,
        "communication_score": communication_score(answer, similarity),
        "covered_concepts": coverage["covered"],
        "missing_concepts": coverage["missing"],
    }
