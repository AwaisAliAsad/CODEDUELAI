"""Interview API: setup, live chat with Nova, finish and report (Modules 3, 4, 5, 6)."""

import random
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.evaluation import FacialMetrics, IntegrityEvent
from app.models.interview import InterviewSession
from app.models.question import Question
from app.models.user import User
from app.schemas.interview import ChatRequest, ChatTurn, FacialMetricsIn, IntegrityIn, InterviewSetupRequest, SessionOut
from app.services import interviewer
from app.services.report import build_report
from app.services.rubric import GAZE_KINDS, integrity_penalty, public_rubric

router = APIRouter(prefix="/api/interview", tags=["Interview"])

DIFFICULTY_ORDER = ["Easy", "Medium", "Hard"]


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
    )


def _own_session(db: Session, session_id: int, user: User) -> InterviewSession:
    s = db.query(InterviewSession).filter_by(id=session_id, user_id=user.id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview session not found.")
    return s


@router.post("/setup", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def create_session(payload: InterviewSetupRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Pick questions of the chosen topic, closest difficulty first, in random order."""
    pool = db.query(Question).filter(Question.topic == payload.topic).all()
    target = DIFFICULTY_ORDER.index(payload.difficulty)
    random.shuffle(pool)
    pool.sort(key=lambda q: abs(DIFFICULTY_ORDER.index(q.difficulty) - target))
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
    return interviewer.start(db, session, user)


@router.post("/session/{session_id}/chat", response_model=ChatTurn)
def chat(session_id: int, payload: ChatRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Send the candidate's message; Nova evaluates it and replies."""
    session = _own_session(db, session_id, user)
    if session.status != "in_progress":
        raise HTTPException(status_code=400, detail="Start the interview before sending answers.")
    return interviewer.reply(db, session, user, payload.message.strip())


@router.post("/session/{session_id}/integrity")
def report_integrity(session_id: int, payload: IntegrityIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Log a cheating signal from the browser. The server decides the penalty."""
    session = _own_session(db, session_id, user)
    if session.status != "in_progress":
        return {"penalty": 0, "logged": False}
    earlier_gaze = db.query(IntegrityEvent).filter(
        IntegrityEvent.session_id == session.id, IntegrityEvent.kind.in_(GAZE_KINDS)
    ).count()
    penalty = integrity_penalty(payload.kind, payload.duration_ms, earlier_gaze)
    kind = "tab_return" if payload.kind == "tab_switch" and not penalty else payload.kind
    db.add(IntegrityEvent(session_id=session.id, kind=kind, duration_ms=payload.duration_ms, penalty=penalty))
    db.commit()
    return {"penalty": penalty, "logged": True, "warning_only": penalty == 0}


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
