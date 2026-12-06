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
    """A cheating signal seen in the browser: tab switch, copy, paste, screenshot key.

    The penalty is decided on the server (services/rubric.py INTEGRITY_RULES),
    so the browser cannot choose its own penalty.
    """

    __tablename__ = "integrity_events"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("interview_sessions.id"), nullable=False, index=True)
    kind = Column(String(30), nullable=False)
    duration_ms = Column(Integer, nullable=False, default=0)
    penalty = Column(Float, nullable=False, default=0.0)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
