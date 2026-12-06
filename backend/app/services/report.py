"""
Builds the final interview report: rubric scores, per question breakdown
and feedback. Improvement tips are RETRIEVED from the RAG knowledge base.
"""

from collections import Counter
from datetime import timezone
from typing import Dict, List

from sqlalchemy.orm import Session

from app.models.evaluation import AnswerEvaluation, FacialMetrics, IntegrityEvent
from app.models.interview import InterviewSession
from app.models.question import Question
from app.services import rag
from app.services.rubric import INTEGRITY_CAP, INTEGRITY_RULES, score_criteria

MIN_CAMERA_SAMPLES = 5


def _per_question(questions: List[Question], evals: List[AnswerEvaluation]) -> List[Dict]:
    """Merge the main answer and follow ups of each question into one result.

    concept coverage = union of concepts covered across all attempts
    accuracy         = best similarity across attempts
    clarity          = average clarity of the attempts
    A question that was never answered scores 0.
    """
    rows = []
    for q in questions:
        attempts = [e for e in evals if e.question_id == q.id]
        covered = {c for e in attempts for c in e.covered_concepts}
        names = q.concept_names
        rows.append({
            "question_id": q.id,
            "prompt": q.prompt,
            "reference_answer": q.reference_answer,
            "answered": bool(attempts),
            "answers": [{"text": e.student_answer, "is_followup": e.is_followup} for e in attempts],
            "covered_concepts": [c for c in names if c in covered],
            "missing_concepts": [c for c in names if c not in covered],
            "concept": round(len(covered & set(names)) / (len(names) or 1) * 100, 1),
            "accuracy": max((e.similarity_score for e in attempts), default=0.0),
            "clarity": round(sum(e.communication_score for e in attempts) / len(attempts), 1) if attempts else 0.0,
        })
    return rows


def _avg(rows: List[Dict], key: str) -> float:
    return round(sum(r[key] for r in rows) / len(rows), 1) if rows else 0.0


def _feedback(session: InterviewSession, rows: List[Dict], criteria: List[Dict], camera_ok: bool) -> Dict:
    covered = Counter(c for r in rows for c in r["covered_concepts"])
    missing = Counter(c for r in rows for c in r["missing_concepts"])

    improvements = []
    for concept, _ in missing.most_common(3):
        hits = rag.retrieve(concept, session.topic, "note", concepts=[concept], k=1)
        if hits:
            improvements.append({"concept": concept, "tip": hits[0]["text"]})

    behaviour = [c for c in criteria if c["group"] == "behaviour"]
    weakest = min(behaviour, key=lambda c: c["score"])
    behaviour_tip = (
        "Your camera was not detected, so behaviour could not be scored. Keep the camera on next time, it is half the score."
        if not camera_ok
        else f"{weakest['label']}: {weakest['descriptor']}"
    )

    answered = sum(1 for r in rows if r["answered"])
    strengths = [c for c, _ in covered.most_common(4)]
    summary = (
        f"You answered {answered} of {len(rows)} {session.topic} questions at {session.difficulty.lower()} level. "
        + (f"You explained {', '.join(strengths[:3])} well. " if strengths else "")
        + (f"Focus next on {', '.join(i['concept'] for i in improvements[:2])}." if improvements else "Keep practising to stay consistent.")
    )
    return {"summary": summary, "strengths": strengths, "improvements": improvements, "behaviour_tip": behaviour_tip}


def _integrity(db: Session, session: InterviewSession) -> Dict:
    """Every cheating signal with its reason, time and deduction."""
    events = db.query(IntegrityEvent).filter_by(session_id=session.id).order_by(IntegrityEvent.id).all()
    rows = [{
        "kind": e.kind,
        "label": INTEGRITY_RULES.get(e.kind, {}).get("label", e.kind),
        "reason": INTEGRITY_RULES.get(e.kind, {}).get("reason", ""),
        "seconds_away": round(e.duration_ms / 1000, 1) if e.duration_ms else None,
        "penalty": e.penalty,
        "at": e.created_at.replace(tzinfo=timezone.utc).isoformat() if e.created_at else None,  # SQLite drops the zone
    } for e in events]
    raw = sum(e.penalty for e in events)
    return {"penalty": round(min(raw, INTEGRITY_CAP), 1), "cap": INTEGRITY_CAP, "events": rows}


def build_report(db: Session, session: InterviewSession) -> Dict:
    questions_by_id = {q.id: q for q in db.query(Question).filter(Question.id.in_(session.question_ids)).all()}
    questions = [questions_by_id[i] for i in session.question_ids if i in questions_by_id]
    evals = db.query(AnswerEvaluation).filter_by(session_id=session.id).all()
    facial = db.query(FacialMetrics).filter_by(session_id=session.id).first()

    camera_ok = bool(facial and facial.total_samples >= MIN_CAMERA_SAMPLES)
    rows = _per_question(questions, evals)

    raw = {
        "face_presence": facial.face_presence_pct if camera_ok else 0.0,
        "eye_contact": facial.eye_contact_pct if camera_ok else 0.0,
        "engagement": facial.engagement_pct if camera_ok else 0.0,
        "concept": _avg(rows, "concept"),
        "accuracy": _avg(rows, "accuracy"),
        "clarity": _avg(rows, "clarity"),
    }
    criteria = score_criteria(raw)
    behaviour_points = round(sum(c["points"] for c in criteria if c["group"] == "behaviour"), 1)
    answer_points = round(sum(c["points"] for c in criteria if c["group"] == "answer"), 1)

    integrity = _integrity(db, session)
    rubric_total = round(behaviour_points + answer_points, 1)

    warnings = []
    if integrity["penalty"]:
        warnings.append(f"{integrity['penalty']} points were deducted for integrity issues. See the Integrity section for each reason.")
    if not camera_ok:
        warnings.append("Camera was not detected during the interview, so all behaviour criteria scored 0.")
    unanswered = sum(1 for r in rows if not r["answered"])
    if unanswered:
        warnings.append(f"{unanswered} question(s) were not answered and count as 0.")

    return {
        "session_id": session.id,
        "topic": session.topic,
        "difficulty": session.difficulty,
        "status": session.status,
        "total_score": round(max(0.0, rubric_total - integrity["penalty"]), 1),
        "rubric_score": rubric_total,
        "integrity": integrity,
        "behaviour_score": behaviour_points,
        "answer_score": answer_points,
        "criteria": criteria,
        "questions": rows,
        "feedback": _feedback(session, rows, criteria, camera_ok),
        "warnings": warnings,
        "transcript": session.transcript or [],
        "created_at": session.created_at,
        "ended_at": session.ended_at,
    }
