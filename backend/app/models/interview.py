from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, JSON, String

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

    total_score = Column(Float, nullable=True)  # saved when the interview ends
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    ended_at = Column(DateTime(timezone=True), nullable=True)
