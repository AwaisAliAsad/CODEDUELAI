"""Interview API: setup, live chat with Nova, finish and report (Modules 3, 4, 5, 6)."""

import random
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.evaluation import FacialMetrics
from app.models.interview import InterviewSession
from app.models.question import Question
from app.models.user import User
from app.core.config import settings
from app.core.crypto import encrypt
from app.schemas.interview import (
    ChatRequest, ChatTurn, ConsentIn, FacialMetricsIn, HeartbeatIn, IntegrityEventIn, InterviewSetupRequest, LivenessIn, SessionOut,
)
from app.services import interviewer
from app.services.report import build_report
from app.services.integrity import catalog, service as integrity
from app.services.rubric import public_rubric

router = APIRouter(prefix="/api/interview", tags=["Interview"])

DIFFICULTY_ORDER = ["Easy", "Medium", "Hard"]
REPEAT_PENALTY = 1.5  # in difficulty levels


def _to_out(s: InterviewSession) -> SessionOut:
    return SessionOut(
        session_id=s.id,
        topic=s.topic,
        difficulty=s.difficulty,
        question_count=s.question_count,
        estimated_minutes=s.question_count * 4,
        status=s.status,
        total_score=s.total_score,
        created_at=s.created_at,
        consent_given=s.consent_at is not None,
        monitoring_mode=s.monitoring_mode,
        liveness_status=s.liveness_status,
    )


def _own_session(db: Session, session_id: int, user: User) -> InterviewSession:
    s = db.query(InterviewSession).filter_by(id=session_id, user_id=user.id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview session not found.")
    return s


@router.post("/setup", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def create_session(payload: InterviewSetupRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Pick questions of the chosen topic: ones this candidate has not had yet, closest difficulty first."""
    pool = db.query(Question).filter(Question.topic == payload.topic).all()
    target = DIFFICULTY_ORDER.index(payload.difficulty)
    seen: dict = {}
    for (ids,) in db.query(InterviewSession.question_ids).filter_by(user_id=user.id).all():
        for qid in ids or []:
            seen[qid] = seen.get(qid, 0) + 1
    random.shuffle(pool)
    # An unseen question one level away beats repeating one at the chosen level; two levels away does not
    pool.sort(key=lambda q: (abs(DIFFICULTY_ORDER.index(q.difficulty) - target) + (REPEAT_PENALTY if seen.get(q.id) else 0),
                             seen.get(q.id, 0)))
    chosen = [q.id for q in pool[: payload.question_count]]

    session = InterviewSession(
        user_id=user.id,
        topic=payload.topic,
        difficulty=payload.difficulty,
        question_count=len(chosen),
        question_ids=chosen,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return _to_out(session)


@router.get("/sessions", response_model=List[SessionOut])
def list_sessions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(InterviewSession).filter_by(user_id=user.id).order_by(InterviewSession.id.desc()).all()
    return [_to_out(s) for s in rows]


@router.get("/session/{session_id}", response_model=SessionOut)
def get_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _to_out(_own_session(db, session_id, user))


@router.post("/session/{session_id}/start", response_model=ChatTurn)
def start_interview(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Nova greets the candidate and asks the first question."""
    session = _own_session(db, session_id, user)
    if session.status == "completed":
        raise HTTPException(status_code=400, detail="This interview is already finished.")
    if not session.consent_at:
        raise HTTPException(status_code=400, detail="Read the monitoring notice and give consent in the lobby first.")
    return interviewer.start(db, session, user)


@router.post("/session/{session_id}/chat", response_model=ChatTurn)
def chat(session_id: int, payload: ChatRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Send the candidate's message; Nova evaluates it and replies."""
    session = _own_session(db, session_id, user)
    if session.status != "in_progress":
        raise HTTPException(status_code=400, detail="Start the interview before sending answers.")
    return interviewer.reply(db, session, user, payload.message.strip())


# ---------------------------------------------------------------- integrity monitoring

@router.post("/session/{session_id}/consent", response_model=SessionOut)
def give_consent(session_id: int, payload: ConsentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Explicit consent before any camera or microphone use. Accommodated mode needs no camera or mic."""
    session = _own_session(db, session_id, user)
    if session.status == "completed":
        raise HTTPException(status_code=400, detail="This interview is already finished.")
    if not payload.browser_monitoring:
        raise HTTPException(status_code=400, detail="Browser activity monitoring is part of every interview. Please accept it to continue.")
    if payload.mode == "full" and not (payload.camera and payload.microphone):
        raise HTTPException(status_code=400, detail="Full monitoring needs camera and microphone consent. Choose the accessible option if you cannot use them.")
    if payload.mode == "accommodated" and not (payload.accommodation_reason or "").strip():
        raise HTTPException(status_code=400, detail="Tell us briefly why camera or microphone cannot be used.")
    session.consent_at = datetime.now(timezone.utc)
    session.consent_version = settings.CONSENT_VERSION
    session.monitoring_mode = payload.mode
    session.accommodation_reason = encrypt(payload.accommodation_reason) if payload.mode == "accommodated" else None
    session.review_status = session.review_status or "pending"
    db.commit()
    return _to_out(session)


def _monitored_session(db: Session, session_id: int, user: User) -> InterviewSession:
    """Events are accepted only for the candidate's own interview, after consent, while it is running."""
    session = _own_session(db, session_id, user)
    if not session.consent_at:
        raise HTTPException(status_code=403, detail="Monitoring needs consent first.")
    return session


@router.post("/session/{session_id}/events")
def report_event(session_id: int, payload: IntegrityEventIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Record one monitoring event. The server decides severity, confidence limit and deduction."""
    session = _monitored_session(db, session_id, user)
    if session.status != "in_progress":
        return {"logged": False, "penalty": 0}
    if not catalog.get(payload.event_type):
        raise HTTPException(status_code=422, detail="Unknown event type.")
    evidence = {k: v for k, v in payload.evidence.items() if isinstance(v, (int, float, str, bool)) and len(str(v)) <= 200}
    event = integrity.record_event(
        db, session, payload.event_type,
        duration_ms=payload.duration_ms, confidence=payload.confidence, evidence=evidence,
    )
    return {"logged": True, **event}


@router.post("/session/{session_id}/heartbeat")
def heartbeat(session_id: int, payload: HeartbeatIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Live status of every monitoring module, sent every few seconds during the interview."""
    session = _monitored_session(db, session_id, user)
    if session.status == "in_progress":
        session.live_status = payload.model_dump()
        session.last_heartbeat_at = datetime.now(timezone.utc)
        db.commit()
    return {"ok": True}


@router.post("/session/{session_id}/liveness", response_model=SessionOut)
def liveness(session_id: int, payload: LivenessIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Result of the optional liveness check in the lobby (head turn and blink)."""
    session = _monitored_session(db, session_id, user)
    session.liveness_status = payload.status
    db.commit()
    if payload.status == "failed":
        details = {k: v for k, v in payload.details.items() if isinstance(v, (int, float, str, bool))}
        integrity.record_event(db, session, "LIVENESS_FAILED", evidence=details)
    return _to_out(session)


@router.post("/session/{session_id}/finish", response_model=SessionOut)
def finish_interview(
    session_id: int,
    payload: FacialMetricsIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Save the Face-API.js behaviour metrics, close the session and store the final score."""
    session = _own_session(db, session_id, user)
    facial = db.query(FacialMetrics).filter_by(session_id=session.id).first() or FacialMetrics(session_id=session.id)
    facial.face_presence_pct = payload.face_presence_pct
    facial.eye_contact_pct = payload.eye_contact_pct
    facial.engagement_pct = payload.engagement_pct
    facial.total_samples = payload.total_samples
    db.add(facial)

    session.status = "completed"
    session.ended_at = datetime.now(timezone.utc)
    db.flush()
    session.total_score = build_report(db, session)["total_score"]
    db.commit()
    return _to_out(session)


@router.get("/session/{session_id}/report")
def get_report(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return build_report(db, _own_session(db, session_id, user))


@router.get("/rubric")
def get_rubric():
    """The published scoring rubric, so the UI can show exactly how scores are made."""
    return public_rubric()
