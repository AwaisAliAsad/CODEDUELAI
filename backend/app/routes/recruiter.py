"""Recruiter integrity review: live status, risk score, event timeline, review, notes and export.

Only users with role "recruiter" or "admin" can call these endpoints
(make one with: python -m app.scripts.make_recruiter someone@example.com).
"""

import json
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.crypto import decrypt, encrypt
from app.core.database import get_db
from app.core.deps import require_recruiter
from app.models.interview import InterviewSession
from app.models.user import User
from app.services.integrity import service as integrity
from app.services.report import build_report

router = APIRouter(prefix="/api/recruiter", tags=["Recruiter: integrity review"])


class EventReview(BaseModel):
    status: Literal["open", "investigate", "dismissed"]
    note: Optional[str] = Field(default=None, max_length=1000)


class SessionReview(BaseModel):
    status: Literal["pending", "cleared", "flagged"]
    notes: Optional[str] = Field(default=None, max_length=4000)


def _session(db: Session, session_id: int) -> InterviewSession:
    s = db.get(InterviewSession, session_id)
    if not s:
        raise HTTPException(status_code=404, detail="Interview not found.")
    return s


def _summary(db: Session, s: InterviewSession, candidate: Optional[User]) -> dict:
    risk = integrity.risk_for(db, s.id)
    events = integrity.events_for(db, s.id)
    return {
        "interview_id": s.id,
        "candidate": {"id": s.user_id, "name": candidate.full_name if candidate else "Unknown", "email": candidate.email if candidate else ""},
        "topic": s.topic,
        "difficulty": s.difficulty,
        "status": s.status,
        "monitoring_mode": s.monitoring_mode,
        "total_score": s.total_score,
        "risk": {"score": risk["score"], "band": risk["band"], "evidence_confidence": risk["evidence_confidence"]},
        "open_events": sum(1 for e in events if e["review_status"] == "open" and e["category"] != "technical"),
        "review_status": s.review_status or "pending",
        "live": integrity.live_status(s),
        "created_at": s.created_at,
        "ended_at": s.ended_at,
    }


@router.get("/sessions")
def list_sessions(
    band: Optional[str] = None,
    review_status: Optional[str] = None,
    _: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
):
    rows = db.query(InterviewSession).filter(InterviewSession.consent_at.isnot(None)).order_by(InterviewSession.id.desc()).limit(200).all()
    users = {u.id: u for u in db.query(User).filter(User.id.in_({r.user_id for r in rows})).all()} if rows else {}
    items = [_summary(db, s, users.get(s.user_id)) for s in rows]
    if band:
        items = [i for i in items if i["risk"]["band"].lower() == band.lower()]
    if review_status:
        items = [i for i in items if i["review_status"] == review_status]
    return items


@router.get("/sessions/{session_id}")
def session_detail(session_id: int, _: User = Depends(require_recruiter), db: Session = Depends(get_db)):
    s = _session(db, session_id)
    candidate = db.get(User, s.user_id)
    report = build_report(db, s)
    return {
        **_summary(db, s, candidate),
        "risk_detail": integrity.risk_for(db, s.id),
        "events": integrity.events_for(db, s.id, with_evidence=True),
        "consent": {
            "given_at": s.consent_at,
            "version": s.consent_version,
            "mode": s.monitoring_mode,
            "accommodation_reason": decrypt(s.accommodation_reason),
            "liveness": s.liveness_status or "not run",
        },
        "review_notes": decrypt(s.review_notes),
        "scores": {
            "total": report["total_score"],
            "rubric": report["rubric_score"],
            "behaviour": report["behaviour_score"],
            "answers": report["answer_score"],
            "deduction": report["integrity"]["penalty"],
        },
    }


@router.patch("/events/{event_id}")
def review_event(event_id: str, payload: EventReview, reviewer: User = Depends(require_recruiter), db: Session = Depends(get_db)):
    """Dismiss a false positive (reason required), mark for investigation, or reopen."""
    try:
        event = integrity.review_event(db, event_id, payload.status, payload.note, reviewer.id)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    _refresh_score(db, event["interview_id"])
    return event


@router.patch("/sessions/{session_id}/review")
def review_session(session_id: int, payload: SessionReview, reviewer: User = Depends(require_recruiter), db: Session = Depends(get_db)):
    """Final recruiter decision on the interview's integrity. The score never decides this alone."""
    s = _session(db, session_id)
    s.review_status = payload.status
    if payload.notes is not None:
        s.review_notes = encrypt(payload.notes.strip())
    s.reviewed_by = reviewer.id
    db.commit()
    return {"review_status": s.review_status, "review_notes": decrypt(s.review_notes)}


@router.get("/sessions/{session_id}/export")
def export_report(
    session_id: int,
    format: Literal["json", "csv"] = Query("json"),
    _: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
):
    detail = session_detail(session_id, _, db)
    name = f"integrity-report-interview-{session_id}"
    if format == "csv":
        return PlainTextResponse(
            integrity.export_csv(detail["events"]),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{name}.csv"'},
        )
    body = json.dumps({**detail, "exported_at": datetime.now(timezone.utc).isoformat()}, default=str, indent=2)
    return PlainTextResponse(body, media_type="application/json", headers={"Content-Disposition": f'attachment; filename="{name}.json"'})


def _refresh_score(db: Session, session_id: int) -> None:
    """Dismissing an event gives its marks back, so the stored total is recalculated."""
    s = db.get(InterviewSession, session_id)
    if s and s.status == "completed":
        s.total_score = build_report(db, s)["total_score"]
        db.commit()
