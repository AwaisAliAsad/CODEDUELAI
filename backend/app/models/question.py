from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, Integer, JSON, String, Text

from app.core.database import Base


class Question(Base):
    """A curated interview question (Module 11: Question Bank).

    `concepts` is a list of dicts:
        {"name", "aliases", "followup", "note"}
    The followup and note texts are also indexed in the RAG knowledge base.
    """

    __tablename__ = "questions"

    id = Column(Integer, primary_key=True, index=True)
    topic = Column(String(80), nullable=False, index=True)
    difficulty = Column(String(30), nullable=False, index=True)
    prompt = Column(Text, nullable=False)
    reference_answer = Column(Text, nullable=False)
    concepts = Column(JSON, nullable=False, default=list)
    source = Column(String(20), default="bank")  # bank (curated JSON) | ai (generated fresh for one interview)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    @property
    def concept_names(self) -> list[str]:
        return [c["name"] for c in self.concepts or []]
