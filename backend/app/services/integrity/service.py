"""
Central integrity event service. Every monitoring module (browser, camera,
microphone, answer analysis) records events through `record_event`, so the
rules for severity, confidence, duplicates and deductions live in one place.
"""

import csv
import io
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt, decrypt_json, encrypt, encrypt_json
from app.models.evaluation import IntegrityEvent
from app.models.interview import InterviewSession
from app.services.integrity import catalog
from app.services.integrity.scoring import compute_risk, load_config

HEARTBEAT_STALE_SECONDS = 15


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    """SQLite returns naive datetimes; they are stored in UTC."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    dt = _aware(dt)
    return dt.isoformat() if dt else None


# ---------------------------------------------------------------- recording

def record_event(
    db: Session,
    session: InterviewSession,
    event_type: str,
    *,
    duration_ms: int = 0,
    confidence: Optional[float] = None,
    evidence: Optional[Dict] = None,
    description: Optional[str] = None,
) -> Dict:
    """Validate, merge duplicates, decide severity and deduction, then store the event."""
    rule = catalog.get(event_type)
    if not rule:
        raise ValueError(f"Unknown integrity event type: {event_type}")
    evidence = evidence or {}
    now = _now()

    # The server never trusts more confidence than this kind of signal can have
    conf = rule["max_conf"] if confidence is None else max(0.0, min(float(confidence), rule["max_conf"]))
    chars = int(evidence.get("chars", 0) or 0)
    severity = catalog.severity_for(event_type, duration_ms, chars)

    # Merge repeats inside the dedupe window: no second deduction for the same moment
    if rule["dedupe_s"]:
        last = (
            db.query(IntegrityEvent)
            .filter_by(session_id=session.id, kind=event_type)
            .order_by(IntegrityEvent.id.desc())
            .first()
        )
        last_seen = _aware(last.last_seen_at or last.created_at) if last else None
        if last and last_seen and (now - last_seen).total_seconds() < rule["dedupe_s"]:
            last.occurrences = (last.occurrences or 1) + 1
            last.duration_ms = (last.duration_ms or 0) + duration_ms
            last.last_seen_at = now
            last.confidence = max(last.confidence or 0, conf)
            db.commit()
            return _public(last, merged=True)

    earlier_gaze = 0
    if event_type in catalog.GAZE_TYPES:
        earlier_gaze = db.query(IntegrityEvent).filter(
            IntegrityEvent.session_id == session.id, IntegrityEvent.kind.in_(catalog.GAZE_TYPES)
        ).count()

    event = IntegrityEvent(
        event_uid=str(uuid.uuid4()),
        session_id=session.id,
        user_id=session.user_id,
        kind=event_type,
        category=rule["category"],
        severity=severity,
        confidence=round(conf, 2),
        description=description or rule["description"],
        duration_ms=duration_ms,
        occurrences=1,
        penalty=catalog.deduction_for(event_type, duration_ms, conf, earlier_gaze, chars),
        evidence=encrypt_json(evidence),
        review_status="open",
        created_at=now,
        last_seen_at=now,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return _public(event, merged=False)


def _public(e: IntegrityEvent, merged: bool = False, with_evidence: bool = False) -> Dict:
    rule = catalog.get(e.kind) or {}
    event_type = catalog.LEGACY_TYPES.get(e.kind, e.kind)
    data = {
        "event_id": e.event_uid or f"legacy-{e.id}",
        "interview_id": e.session_id,
        "candidate_id": e.user_id,
        "event_type": event_type,
        "category": e.category or rule.get("category"),
        "severity": e.severity or rule.get("severity", "LOW"),
        "confidence": e.confidence if e.confidence is not None else rule.get("max_conf", 0.5),
        "label": rule.get("label", event_type),
        "description": e.description or rule.get("description", ""),
        "timestamp": _iso(e.created_at),
        "last_seen": _iso(e.last_seen_at),
        "duration_ms": e.duration_ms or 0,
        "occurrences": e.occurrences or 1,
        "penalty": e.penalty or 0.0,
        "review_status": e.review_status or "open",
        "merged": merged,
        "evidence_ref": f"evidence:{e.event_uid or e.id}",
    }
    if with_evidence:
        data["evidence"] = decrypt_json(e.evidence)
        data["review_note"] = decrypt(e.review_note)
        data["reviewed_at"] = _iso(e.reviewed_at)
    return data


# ---------------------------------------------------------------- reading

def events_for(db: Session, session_id: int, with_evidence: bool = False) -> List[Dict]:
    rows = db.query(IntegrityEvent).filter_by(session_id=session_id).order_by(IntegrityEvent.id).all()
    return [_public(e, with_evidence=with_evidence) for e in rows]


def deductions(db: Session, session_id: int) -> Dict:
    """Marks deducted from the interview score. Events a recruiter dismissed give their marks back."""
    events = events_for(db, session_id)
    raw = sum(e["penalty"] for e in events if e["review_status"] != "dismissed")
    return {"penalty": round(min(raw, catalog.DEDUCTION_CAP), 1), "cap": catalog.DEDUCTION_CAP, "events": events}


def risk_for(db: Session, session_id: int) -> Dict:
    events = events_for(db, session_id)
    scoring_input = [
        {
            "type": e["event_type"], "category": e["category"], "severity": e["severity"],
            "confidence": e["confidence"], "duration_ms": e["duration_ms"], "occurrences": e["occurrences"],
            "created_at": datetime.fromisoformat(e["timestamp"]) if e["timestamp"] else 0, "status": e["review_status"],
        }
        for e in events
    ]
    dedupe = {k: v["dedupe_s"] for k, v in catalog.CATALOG.items()}
    return compute_risk(scoring_input, load_config(), dedupe)


def live_status(session: InterviewSession) -> Dict:
    """Last heartbeat from the candidate's browser, marked offline when it stops."""
    beat = _aware(session.last_heartbeat_at)
    age = (_now() - beat).total_seconds() if beat else None
    online = age is not None and age < HEARTBEAT_STALE_SECONDS and session.status == "in_progress"
    return {"online": online, "seconds_since_heartbeat": round(age, 1) if age is not None else None, **(session.live_status or {})}


# ---------------------------------------------------------------- recruiter review

def review_event(db: Session, event_uid: str, status: str, note: Optional[str], reviewer_id: int) -> Dict:
    event = db.query(IntegrityEvent).filter_by(event_uid=event_uid).first()
    if not event:
        raise LookupError("Event not found.")
    if status == "dismissed" and not (note or "").strip():
        raise ValueError("Give a reason when dismissing an event as a false positive.")
    event.review_status = status
    if note is not None:
        event.review_note = encrypt(note.strip())
    event.reviewed_by = reviewer_id
    event.reviewed_at = _now()
    db.commit()
    return _public(event, with_evidence=True)


def export_csv(events: List[Dict]) -> str:
    buffer = io.StringIO()
    fields = ["event_id", "timestamp", "event_type", "category", "severity", "confidence", "duration_ms",
              "occurrences", "penalty", "review_status", "description", "review_note"]
    writer = csv.DictWriter(buffer, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    writer.writerows(events)
    return buffer.getvalue()


# ---------------------------------------------------------------- retention and old data

def purge_expired(db: Session, now: Optional[datetime] = None) -> int:
    """Delete integrity events and live monitoring data of interviews older than the retention period."""
    cutoff = (now or _now()) - timedelta(days=settings.INTEGRITY_RETENTION_DAYS)
    old = db.query(InterviewSession).filter(InterviewSession.ended_at.isnot(None), InterviewSession.ended_at < cutoff).all()
    removed = 0
    for s in old:
        removed += db.query(IntegrityEvent).filter_by(session_id=s.id).delete()
        s.live_status = None
        s.accommodation_reason = None
    db.commit()
    return removed


def upgrade_legacy_events(db: Session) -> None:
    """Fill the new columns for events saved by the earlier version of the app."""
    for e in db.query(IntegrityEvent).filter(IntegrityEvent.event_uid.is_(None)).all():
        new_type = catalog.LEGACY_TYPES.get(e.kind, e.kind)
        rule = catalog.get(new_type) or {}
        session = db.get(InterviewSession, e.session_id)
        e.event_uid = str(uuid.uuid4())
        e.kind = new_type
        e.user_id = session.user_id if session else None
        e.category = rule.get("category", "browser")
        e.severity = catalog.severity_for(new_type, e.duration_ms or 0)
        e.confidence = rule.get("max_conf", 0.5)
        e.description = rule.get("description", "")
        e.occurrences = 1
        e.review_status = "open"
        e.last_seen_at = e.created_at
    db.commit()
