from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text

from app.core.database import Base


class AnswerEvaluation(Base):
    """One spoken or typed answer and the scores the evaluator gave it.

    A main answer and its follow up answers share the same question_id.
    The report merges them per question, so follow ups never drag a score down.
    """

    __tablename__ = "answer_evaluations"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("interview_sessions.id"), nullable=False, index=True)
    question_id = Column(Integer, ForeignKey("questions.id"), nullable=False, index=True)
    is_followup = Column(Boolean, nullable=False, default=False)
    student_answer = Column(Text, nullable=False)
    similarity_score = Column(Float, nullable=False)      # 0 to 100 (accuracy vs reference answer)
    concept_score = Column(Float, nullable=False)         # 0 to 100 (share of key concepts covered)
    communication_score = Column(Float, nullable=False)   # 0 to 100 (clarity of the explanation)
    covered_concepts = Column(JSON, nullable=False, default=list)
    missing_concepts = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class FacialMetrics(Base):
    """Behaviour metrics measured in the browser by Face-API.js (no video is uploaded)."""

    __tablename__ = "facial_metrics"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("interview_sessions.id"), unique=True, nullable=False)
    face_presence_pct = Column(Float, nullable=False, default=0.0)
    eye_contact_pct = Column(Float, nullable=False, default=0.0)
    engagement_pct = Column(Float, nullable=False, default=0.0)
    total_samples = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class IntegrityEvent(Base):
    """One integrity event (tab switch, extra face, background speech, ...).

    Created only by services/integrity/service.py, which decides severity,
    confidence limits, merging of duplicates and any mark deduction.
    Evidence and recruiter notes are stored encrypted. No video or audio is stored.
    """

    __tablename__ = "integrity_events"

    id = Column(Integer, primary_key=True, index=True)
    event_uid = Column(String(36), index=True)                 # public event ID
    session_id = Column(Integer, ForeignKey("interview_sessions.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)  # the candidate
    kind = Column(String(40), nullable=False)                  # event type, e.g. TAB_SWITCH
    category = Column(String(20))                              # visual | audio | browser | identity | answer | technical
    severity = Column(String(10))                              # INFO | LOW | MEDIUM | HIGH
    confidence = Column(Float)                                 # 0 to 1, separate from severity
    description = Column(Text)
    duration_ms = Column(Integer, nullable=False, default=0)
    occurrences = Column(Integer, default=1)                   # merged repeats inside the dedupe window
    penalty = Column(Float, nullable=False, default=0.0)       # marks deducted
    evidence = Column(Text)                                    # encrypted JSON (numbers only, no media)
    review_status = Column(String(20), default="open")         # open | investigate | dismissed
    review_note = Column(Text)                                 # encrypted
    reviewed_by = Column(Integer, ForeignKey("users.id"))
    reviewed_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    last_seen_at = Column(DateTime(timezone=True))
