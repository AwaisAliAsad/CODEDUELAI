from datetime import datetime
from typing import List

from pydantic import BaseModel, Field

from app.schemas.interview import DifficultyType, TopicType


class ConceptIn(BaseModel):
    name: str
    aliases: List[str] = []
    followup: str = Field(..., min_length=5)
    note: str = Field(..., min_length=5)


class QuestionCreate(BaseModel):
    topic: TopicType
    difficulty: DifficultyType
    prompt: str = Field(..., min_length=10)
    reference_answer: str = Field(..., min_length=20)
    concepts: List[ConceptIn] = Field(..., min_length=1)


class QuestionOut(BaseModel):
    id: int
    topic: str
    difficulty: str
    prompt: str
    reference_answer: str
    concepts: List[ConceptIn]
    created_at: datetime

    class Config:
        from_attributes = True
