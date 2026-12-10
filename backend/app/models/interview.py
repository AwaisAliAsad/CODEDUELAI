from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text

from app.core.database import Base


class InterviewSession(Base):
    """One interview: its plan, where the conversation is, and the transcript."""

    __tablename__ = "interview_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    topic = Column(String(80), nullable=False)
    difficulty = Column(String(30), nullable=False)
    question_count = Column(Integer, nullable=False, default=5)
    question_ids = Column(JSON, nullable=False, default=list)

    # planned | in_progress | completed
    status = Column(String(30), nullable=False, default="planned")

    # Conversation state (the AI interviewer reads and updates these)
    current_index = Column(Integer, nullable=False, default=0)
    followup_count = Column(Integer, nullable=False, default=0)
    transcript = Column(JSON, nullable=False, default=list)  # [{speaker, text, kind}]
    pending_answer = Column(Text, nullable=True)  # first part of an answer the candidate is still giving

    behaviour_weight = Column(Integer, nullable=True)  # points out of 100 for behaviour (10 to 90); empty = 50
    total_score = Column(Float, nullable=True)  # saved when the interview ends

    # Integrity monitoring (see services/integrity)
    consent_at = Column(DateTime(timezone=True), nullable=True)   # explicit consent before any camera or mic use
    consent_version = Column(String(20), nullable=True)
    monitoring_mode = Column(String(20), nullable=True)           # full | accommodated
    accommodation_reason = Column(Text, nullable=True)            # encrypted
    liveness_status = Column(String(20), nullable=True)           # passed | failed | skipped
    live_status = Column(JSON, nullable=True)                     # last heartbeat from the candidate's browser
    last_heartbeat_at = Column(DateTime(timezone=True), nullable=True)
    review_status = Column(String(20), nullable=True)             # pending | cleared | flagged (recruiter)
    review_notes = Column(Text, nullable=True)                    # encrypted
    reviewed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    ended_at = Column(DateTime(timezone=True), nullable=True)
